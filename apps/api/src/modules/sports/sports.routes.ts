import { Router } from 'express';
import { z } from 'zod';
import { EnrollmentStatus, Role } from '@prisma/client';
import { audit } from '../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { notifyMany } from '../../lib/notify';
import { prisma } from '../../lib/prisma';
import { asyncHandler, authenticate, requireRole } from '../../middleware/auth';
import { currentYear, requireCurrentYear } from '../common/academic';
import { requireSport, visibleSportIds } from '../common/access';
import { addStatus, emptyStats, finishStats } from '../common/stats';

const router = Router();
router.use(authenticate);
const idParam = z.string().uuid();

// ───────── sports ─────────
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const ids = await visibleSportIds(req.user!);
    const year = await currentYear();
    const sports = await prisma.sport.findMany({
      where: { ...(ids ? { id: { in: ids } } : {}), ...(['DIRECTOR','ADMIN'].includes(req.user!.role) ? {} : { isActive: true }) },
      orderBy: { name: 'asc' },
      select: {
        id: true, name: true, category: true, isActive: true,
        coaches: { select: { coach: { select: { id: true, user: { select: { fullName: true } } } } } },
        _count: { select: { enrollments: { where: { status: 'ACTIVE', academicYearId: year?.id } } } },
      },
    });
    res.json({
      items: sports.map((s) => ({
        id: s.id, name: s.name, category: s.category, isActive: s.isActive,
        activeAthletes: s._count.enrollments,
        coaches: s.coaches.map((c) => ({ staffId: c.coach.id, fullName: c.coach.user.fullName })),
      })),
    });
  }),
);

const sportBody = z.object({ name: z.string().trim().min(2).max(60), category: z.string().trim().max(40).optional() });

router.post(
  '/',
  requireRole(Role.DIRECTOR, Role.ADMIN),
  asyncHandler(async (req, res) => {
    const b = sportBody.parse(req.body);
    const sport = await prisma.sport.create({ data: { name: b.name, category: b.category || null } });
    await audit(prisma, { action: 'sport.create', entityType: 'Sport', entityId: sport.id, req });
    res.status(201).json(sport);
  }),
);

router.patch(
  '/:id',
  requireRole(Role.DIRECTOR, Role.ADMIN),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const b = sportBody.partial().extend({ isActive: z.boolean().optional() }).parse(req.body);
    const exists = await prisma.sport.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw notFound('Sport not found');
    const sport = await prisma.sport.update({ where: { id }, data: { name: b.name, category: b.category, isActive: b.isActive } });
    await audit(prisma, { action: 'sport.update', entityType: 'Sport', entityId: id, metadata: b, req });
    res.json(sport);
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const access = await requireSport(req.user!, id, 'read');
    const [sport, year] = await Promise.all([
      prisma.sport.findUniqueOrThrow({
        where: { id },
        select: {
          id: true, name: true, category: true, isActive: true,
          coaches: { select: { coach: { select: { id: true, user: { select: { fullName: true } } } } } },
        },
      }),
      currentYear(),
    ]);
    res.json({
      ...sport,
      coaches: sport.coaches.map((c) => ({ staffId: c.coach.id, fullName: c.coach.user.fullName })),
      currentYear: year ? { id: year.id, label: year.label } : null,
      canManage: access.write,
      isDirector: ['DIRECTOR','ADMIN'].includes(req.user!.role),
    });
  }),
);

// ───────── coach assignment (Director) ─────────
router.post(
  '/:id/coaches',
  requireRole(Role.DIRECTOR, Role.ADMIN),
  asyncHandler(async (req, res) => {
    const sportId = idParam.parse(req.params.id);
    const { staffId } = z.object({ staffId: z.string().uuid() }).parse(req.body);
    const [sport, staff] = await Promise.all([
      prisma.sport.findUnique({ where: { id: sportId }, select: { id: true } }),
      prisma.staffProfile.findUnique({ where: { id: staffId }, include: { user: { select: { role: true, id: true } } } }),
    ]);
    if (!sport) throw notFound('Sport not found');
    if (!staff || staff.user.role !== 'COACH') throw badRequest('Only staff with the coach role can be assigned to a sport');
    await prisma.coachAssignment.upsert({
      where: { coachId_sportId: { coachId: staffId, sportId } },
      update: {},
      create: { coachId: staffId, sportId },
    });
    await audit(prisma, { action: 'sport.coach_assign', entityType: 'Sport', entityId: sportId, metadata: { staffId }, req });
    res.status(204).end();
  }),
);

router.delete(
  '/:id/coaches/:staffId',
  requireRole(Role.DIRECTOR, Role.ADMIN),
  asyncHandler(async (req, res) => {
    const sportId = idParam.parse(req.params.id);
    const staffId = idParam.parse(req.params.staffId);
    await prisma.coachAssignment.deleteMany({ where: { coachId: staffId, sportId } });
    await audit(prisma, { action: 'sport.coach_remove', entityType: 'Sport', entityId: sportId, metadata: { staffId }, req });
    res.status(204).end();
  }),
);

// ───────── roster with attendance percentages (staff only) ─────────
router.get(
  '/:id/enrollments',
  asyncHandler(async (req, res) => {
    const sportId = idParam.parse(req.params.id);
    if (req.user!.role === 'STUDENT') throw forbidden();
    await requireSport(req.user!, sportId, 'read');
    const { academicYearId } = z.object({ academicYearId: z.string().uuid().optional() }).parse(req.query);
    const year = academicYearId ? await prisma.academicYear.findUnique({ where: { id: academicYearId } }) : await requireCurrentYear();
    if (!year) throw notFound('Academic year not found');

    const [rows, grouped] = await Promise.all([
      prisma.sportEnrollment.findMany({
        where: { sportId, academicYearId: year.id },
        select: {
          id: true, status: true, position: true, enrolledAt: true,
          student: { select: { id: true, registerNo: true, program: true, department: true, yearOfStudy: true, user: { select: { fullName: true } } } },
        },
      }),
      prisma.attendanceRecord.groupBy({
        by: ['studentId', 'status'],
        where: { session: { sportId, startsAt: { gte: year.startDate, lt: new Date(year.endDate.getTime() + 86_400_000) } } },
        _count: { _all: true },
      }),
    ]);

    const stats = new Map<string, ReturnType<typeof emptyStats>>();
    for (const g of grouped) {
      const s = stats.get(g.studentId) ?? emptyStats();
      addStatus(s, g.status, g._count._all);
      stats.set(g.studentId, s);
    }
    const order: Record<EnrollmentStatus, number> = { ACTIVE: 0, PAUSED: 1, WITHDRAWN: 2 };
    const items = rows
      .map((r) => ({ ...r, attendance: finishStats(stats.get(r.student.id) ?? emptyStats()) }))
      .sort((a, b) => order[a.status] - order[b.status] || a.student.user.fullName.localeCompare(b.student.user.fullName));
    res.json({ academicYear: { id: year.id, label: year.label }, items });
  }),
);

const enrolBody = z.object({
  registerNo: z.string().trim().min(3).max(30),
  position: z.string().trim().max(60).optional(),
  academicYearId: z.string().uuid().optional(),
});

router.post(
  '/:id/enrollments',
  asyncHandler(async (req, res) => {
    const sportId = idParam.parse(req.params.id);
    await requireSport(req.user!, sportId, 'write');
    const b = enrolBody.parse(req.body);

    const [sport, student] = await Promise.all([
      prisma.sport.findUniqueOrThrow({ where: { id: sportId } }),
      prisma.studentProfile.findUnique({
        where: { registerNo: b.registerNo.toUpperCase() },
        include: { user: { select: { id: true, status: true } } },
      }),
    ]);
    if (!sport.isActive) throw conflict('This sport is inactive');
    if (!student || student.user.status !== 'ACTIVE') throw notFound('No active student has this register number');

    const year = b.academicYearId ? await prisma.academicYear.findUnique({ where: { id: b.academicYearId } }) : await requireCurrentYear();
    if (!year) throw notFound('Academic year not found');

    const key = { studentId_sportId_academicYearId: { studentId: student.id, sportId, academicYearId: year.id } };
    const existing = await prisma.sportEnrollment.findUnique({ where: key });
    if (existing?.status === 'ACTIVE') throw conflict('This student is already enrolled in this sport');

    const enrollment = await prisma.$transaction(async (tx) => {
      const e = await tx.sportEnrollment.upsert({
        where: key,
        update: { status: 'ACTIVE', position: b.position ?? existing?.position ?? null },
        create: { studentId: student.id, sportId, academicYearId: year.id, position: b.position || null },
      });
      await notifyMany(tx, [student.user.id], {
        type: 'SYSTEM',
        title: `Enrolled in ${sport.name}`,
        body: `You have been enrolled in ${sport.name} for ${year.label}.`,
        link: '/my-sports',
      });
      await audit(tx, { action: 'enrollment.create', entityType: 'SportEnrollment', entityId: e.id, req });
      return e;
    });
    res.status(201).json(enrollment);
  }),
);

export default router;
