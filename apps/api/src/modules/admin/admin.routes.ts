import { Prisma, Role, UserStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { badRequest, conflict, forbidden } from '../../lib/errors';
import { asyncHandler as wrap, authenticate, requireRole } from '../../middleware/auth';
import { account, catalogs, directory, flatten, revoke, roles, save, target, temporary } from './accounts';
import imports, { workbook } from './imports';

const r = Router();
r.use(authenticate, requireRole(Role.DIRECTOR, Role.ADMIN), (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
const uuid = z.string().uuid();
const serial = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
const page = z.coerce.number().int().min(1).max(100000).default(1);
r.use('/imports', imports);
r.get(
  '/summary',
  wrap(async (req, res) => {
    const director = req.user!.role === 'DIRECTOR';
    const actorId = director ? undefined : req.user!.id;
    const [catalog, counts, batches, recent, athletes] = await Promise.all([
      catalogs(prisma),
      prisma.user.groupBy({
        by: ['role', 'status'],
        where: { role: { in: roles(req.user!.role) } },
        _count: true,
      }),
      prisma.importBatch.findMany({
        where: { actorId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { actor: { select: { fullName: true } } },
      }),
      prisma.auditLog.findMany({
        where: {
          actorId,
          OR: ['account.', 'import.', 'department.', 'year.', 'sport.'].map((startsWith) => ({
            action: { startsWith },
          })),
        },
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: { actor: { select: { fullName: true } } },
      }),
      prisma.studentProfile.count({
        where: {
          user: { status: 'ACTIVE' },
          enrollments: { some: { status: 'ACTIVE', academicYear: { isCurrent: true } } },
        },
      }),
    ]);
    res.json({ ...catalog, counts, batches, recent, athletes });
  }),
);

const filters = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.union([z.nativeEnum(Role), z.literal('STAFF')]).optional(),
  department: z.string().optional(),
  year: z.string().optional(),
  sport: z.string().optional(),
  status: z.nativeEnum(UserStatus).optional(),
  page,
});
r.get(
  '/users',
  wrap(async (req, res) => {
    const f = filters.parse(req.query);
    const contains = { contains: f.q, mode: 'insensitive' as const };
    const sportId = f.sport;
    const where: Prisma.UserWhereInput = {
      role: {
        in: roles(req.user!.role).filter(
          (v) => !f.role || (f.role === 'STAFF' ? v !== 'STUDENT' : v === f.role),
        ),
      },
      status: f.status,
      AND: [
        f.q
          ? {
              OR: [
                { fullName: contains },
                { email: contains },
                { student: { registerNo: contains } },
                { staff: { employeeId: contains } },
              ],
            }
          : {},
        f.department
          ? { OR: [{ staff: { department: f.department } }, { student: { department: f.department } }] }
          : {},
        sportId || f.year
          ? {
              OR: [
                { student: { enrollments: { some: { sportId, academicYearId: f.year, status: 'ACTIVE' } } } },
                ...(f.year
                  ? []
                  : [
                      { staff: { coachAssignments: { some: { sportId } } } },
                      { staff: { hodScopes: { some: { sportId } } } },
                    ]),
              ],
            }
          : {},
      ],
    };
    const exporting = req.query.export === 'xlsx';
    const total = await prisma.user.count({ where });
    if (exporting && total > 10000) throw badRequest('Narrow the export to 10,000 accounts.');
    const items = (
      await prisma.user.findMany({
        where,
        select: directory,
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        skip: exporting ? 0 : (f.page - 1) * 25,
        take: exporting ? 10000 : 25,
      })
    ).map(flatten);
    if (exporting) {
      await audit(prisma, {
        req,
        action: 'account.export',
        entityType: 'User',
        metadata: { count: items.length },
      });
      await workbook(
        res,
        'Directory',
        [
          'ID',
          'Full name',
          'Email',
          'Phone',
          'Role',
          'Department',
          'Programme',
          'Year',
          'Section',
          'Designation',
          'Current sports',
          'Status',
          'Last login',
        ],
        items.map((x) => [
          x.identifier,
          x.fullName,
          x.email,
          x.phone,
          x.role,
          x.department,
          x.program,
          x.yearOfStudy,
          x.section,
          x.designation,
          x.sports.join(', '),
          x.status,
          x.lastLoginAt?.toISOString(),
        ]),
      );
      return;
    }
    res.json({ items, total, page: f.page, pageSize: 25 });
  }),
);

r.post(
  '/users',
  wrap(async (req, res) => {
    const d = account.parse(req.body);
    if (!roles(req.user!.role).includes(d.role)) throw forbidden();
    const cred = await temporary();
    const id = await prisma.$transaction(async (tx) => save(tx, req, d, await catalogs(tx), cred), serial);
    res.status(201).json({ id, email: d.email, password: cred.password });
  }),
);
r.patch(
  '/users/:id',
  wrap(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { updatedAt, ...d } = req.body;
    await prisma.$transaction(async (tx) => {
      const old = await target(tx, req, id);
      if (old.updatedAt.toISOString() !== updatedAt) throw conflict('Account changed. Reload and try again.');
      await save(tx, req, account.parse(d), await catalogs(tx), undefined, id);
    }, serial);
    res.status(204).end();
  }),
);

r.post(
  '/users/:id/reset',
  wrap(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const cred = await temporary();
    const email = await prisma.$transaction(async (tx) => {
      const old = await target(tx, req, id);
      if (old.status !== 'ACTIVE') throw conflict('Activate this account first.');
      await tx.user.update({ where: { id }, data: { ...cred.fields, sessionVersion: { increment: 1 } } });
      await revoke(tx, id);
      await audit(tx, { req, action: 'account.reset', entityType: 'User', entityId: id });
      return old.email;
    }, serial);
    res.json({ email, password: cred.password });
  }),
);
r.post(
  '/status',
  wrap(async (req, res) => {
    const { ids, status } = z
      .object({ ids: z.array(uuid).min(1).max(100), status: z.enum(['ACTIVE', 'INACTIVE']) })
      .parse(req.body);
    await prisma.$transaction(async (tx) => {
      for (const id of new Set(ids)) {
        await target(tx, req, id);
        await tx.user.update({ where: { id }, data: { status, sessionVersion: { increment: 1 } } });
        await revoke(tx, id);
        await audit(tx, {
          req,
          action: 'account.status',
          entityType: 'User',
          entityId: id,
          metadata: { status },
        });
      }
    }, serial);
    res.status(204).end();
  }),
);
r.post(
  '/departments',
  wrap(async (req, res) => {
    const { name, active } = z
      .object({ name: z.string().trim().min(1).max(100), active: z.boolean() })
      .parse(req.body);
    await prisma.$transaction(async (tx) => {
      const existing = await tx.department.findFirst({
        where: { name: { equals: name, mode: 'insensitive' } },
      });
      if (existing && existing.name !== name) throw conflict('Department already exists as ' + existing.name);
      await tx.department.upsert({ where: { name }, create: { name, active }, update: { active } });
      await audit(tx, {
        req,
        action: 'department.save',
        entityType: 'Department',
        metadata: { name, active },
      });
    }, serial);
    res.status(204).end();
  }),
);
r.post(
  '/years',
  wrap(async (req, res) => {
    const { label, startDate, endDate, isCurrent } = z
      .object({
        label: z.string().trim().min(3).max(32),
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        isCurrent: z.boolean(),
      })
      .parse(req.body);
    if (endDate <= startDate) throw badRequest('End date must follow start date.');
    await prisma.$transaction(async (tx) => {
      const existing = await tx.academicYear.findUnique({ where: { label } });
      if (
        existing &&
        (!isCurrent || existing.startDate.getTime() !== +startDate || existing.endDate.getTime() !== +endDate)
      )
        throw conflict('This year already exists. Select it from the list.');
      if (
        !existing &&
        (await tx.academicYear.findFirst({
          where: { startDate: { lte: endDate }, endDate: { gte: startDate } },
        }))
      )
        throw conflict('Academic year overlaps another year.');
      if (isCurrent)
        await tx.academicYear.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } });
      const y = await tx.academicYear.upsert({
        where: { label },
        create: { label, startDate, endDate, isCurrent },
        update: { isCurrent: true },
      });
      await audit(tx, {
        req,
        action: 'year.save',
        entityType: 'AcademicYear',
        entityId: y.id,
        metadata: { label, isCurrent },
      });
    }, serial);
    res.status(204).end();
  }),
);

r.get(
  '/audit',
  requireRole(Role.DIRECTOR),
  wrap(async (req, res) => {
    const p = page.parse(req.query.page);
    const actorId = uuid.optional().parse(req.query.actorId);
    const where = {
      actorId,
      action: { contains: z.string().max(80).optional().parse(req.query.q), mode: 'insensitive' as const },
    };
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (p - 1) * 25,
        take: 25,
        include: { actor: { select: { fullName: true } } },
      }),
      prisma.auditLog.count({ where }),
    ]);
    res.json({ items, total, page: p, pageSize: 25 });
  }),
);
// Operations staff see OD status only, with no attachments or decision endpoints.
r.get(
  '/od',
  wrap(async (req, res) => {
    const p = page.parse(req.query.page);
    const where = { type: 'ON_DUTY' as const };
    const items = await prisma.application.findMany({
      where,
      select: {
        id: true,
        referenceNo: true,
        status: true,
        fromDate: true,
        toDate: true,
        student: { select: { registerNo: true, user: { select: { fullName: true } } } },
      },
      orderBy: { submittedAt: 'desc' },
      skip: (p - 1) * 25,
      take: 25,
    });
    res.json({ items, total: await prisma.application.count({ where }), page: p, pageSize: 25 });
  }),
);
export default r;
