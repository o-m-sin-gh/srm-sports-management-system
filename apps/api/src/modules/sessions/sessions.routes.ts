import { Router } from 'express';
import { z } from 'zod';
import { AttendanceStatus, Prisma, SessionType } from '@prisma/client';
import { audit } from '../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { notifyMany } from '../../lib/notify';
import { prisma } from '../../lib/prisma';
import { WEEK_MS, fmtIST, istDayStart } from '../../lib/time';
import { asyncHandler, authenticate } from '../../middleware/auth';
import { currentYear, yearFor } from '../common/academic';
import { requireSport, sportAccess, staffOf, visibleSportIds, type SportAccess, type U } from '../common/access';

const router = Router();
router.use(authenticate, (req, _res, next) => {
  if (req.user!.role === 'ADMIN' && req.method !== 'GET') throw forbidden();
  next();
});
const idParam = z.string().uuid();

/** Attendance can be taken from 30 minutes before the session starts. */
const MARKING_LEAD_MS = 30 * 60 * 1000;
const MAX_DURATION_MS = 12 * 60 * 60 * 1000;

const sessionSelect = {
  id: true, title: true, type: true, venue: true, startsAt: true, endsAt: true, plan: true, notes: true,
  sport: { select: { id: true, name: true } },
  coach: { select: { id: true, user: { select: { fullName: true } } } },
  _count: { select: { attendance: true } },
} satisfies Prisma.TrainingSessionSelect;

async function studentIdOf(user: U) {
  const sp = await prisma.studentProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
  return sp?.id ?? null;
}

// ───────── list ─────────
const listSchema = z.object({
  sportId: z.string().uuid().optional(),
  type: z.nativeEnum(SessionType).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const f = listSchema.parse(req.query);
    const ids = await visibleSportIds(req.user!);
    const where: Prisma.TrainingSessionWhereInput = {
      AND: [
        ids ? { sportId: { in: ids } } : {},
        f.sportId ? { sportId: f.sportId } : {},
        f.type ? { type: f.type } : {},
        f.from || f.to ? { startsAt: { gte: f.from, lte: f.to } } : {},
      ],
    };
    const [total, items] = await Promise.all([
      prisma.trainingSession.count({ where }),
      prisma.trainingSession.findMany({
        where,
        orderBy: { startsAt: f.order },
        skip: (f.page - 1) * f.pageSize,
        take: f.pageSize,
        select: sessionSelect,
      }),
    ]);

    let mine = new Map<string, AttendanceStatus>();
    if (req.user!.role === 'STUDENT' && items.length) {
      const studentId = await studentIdOf(req.user!);
      const recs = studentId
        ? await prisma.attendanceRecord.findMany({ where: { studentId, sessionId: { in: items.map((i) => i.id) } }, select: { sessionId: true, status: true } })
        : [];
      mine = new Map(recs.map((r) => [r.sessionId, r.status]));
    }
    res.json({
      items: items.map((s) => ({
        id: s.id, title: s.title, type: s.type, venue: s.venue, startsAt: s.startsAt, endsAt: s.endsAt,
        sport: s.sport, coachName: s.coach.user.fullName, attendanceMarked: s._count.attendance,
        myAttendance: mine.get(s.id) ?? null,
      })),
      total, page: f.page, pageSize: f.pageSize,
    });
  }),
);

// ───────── create (optionally repeating weekly) ─────────
const createSchema = z
  .object({
    sportId: z.string().uuid(),
    type: z.nativeEnum(SessionType).default('PRACTICE'),
    title: z.string().trim().min(3).max(120),
    venue: z.string().trim().max(120).optional(),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    plan: z.string().trim().max(4000).optional(),
    notes: z.string().trim().max(2000).optional(),
    repeatWeeks: z.coerce.number().int().min(1).max(26).default(1),
    coachStaffId: z.string().uuid().optional(),
  })
  .refine((d) => d.endsAt > d.startsAt, { message: 'endsAt must be after startsAt', path: ['endsAt'] })
  .refine((d) => d.endsAt.getTime() - d.startsAt.getTime() <= MAX_DURATION_MS, { message: 'A session cannot be longer than 12 hours', path: ['endsAt'] });

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const d = createSchema.parse(req.body);
    await requireSport(req.user!, d.sportId, 'write');
    const sport = await prisma.sport.findUniqueOrThrow({ where: { id: d.sportId } });
    if (!sport.isActive) throw conflict('This sport is inactive');

    const me = await staffOf(req.user!.id);
    if (!me) throw forbidden('No staff profile is linked to this account');
    let coachId = me.id;
    if (req.user!.role === 'DIRECTOR' && d.coachStaffId) {
      const assigned = await prisma.coachAssignment.findUnique({ where: { coachId_sportId: { coachId: d.coachStaffId, sportId: d.sportId } } });
      if (!assigned) throw badRequest('That coach is not assigned to this sport');
      coachId = d.coachStaffId;
    }

    const year = await currentYear();
    const sessions = await prisma.$transaction(async (tx) => {
      const created = [];
      for (let i = 0; i < d.repeatWeeks; i++) {
        created.push(
          await tx.trainingSession.create({
            data: {
              sportId: d.sportId, coachId, type: d.type, title: d.title, venue: d.venue || null,
              startsAt: new Date(d.startsAt.getTime() + i * WEEK_MS),
              endsAt: new Date(d.endsAt.getTime() + i * WEEK_MS),
              plan: d.plan || null, notes: d.notes || null,
            },
            select: { id: true, startsAt: true },
          }),
        );
      }
      // One notification per student per request, however many weeks were created
      const athletes = await tx.sportEnrollment.findMany({
        where: { sportId: d.sportId, status: 'ACTIVE', academicYearId: year?.id },
        select: { student: { select: { userId: true } } },
      });
      await notifyMany(tx, athletes.map((a) => a.student.userId), {
        type: 'TRAINING_SCHEDULE',
        title: `New ${sport.name} session`,
        body: `${d.title} on ${fmtIST(d.startsAt)}${d.repeatWeeks > 1 ? `, repeating weekly for ${d.repeatWeeks} weeks` : ''}.`,
        link: `/sessions/${created[0].id}`,
      });
      await audit(tx, { action: 'session.create', entityType: 'TrainingSession', entityId: created[0].id, metadata: { count: created.length }, req });
      return created;
    });
    res.status(201).json({ items: sessions });
  }),
);

// ───────── helpers shared by detail, edit and attendance ─────────
async function loadSession(user: U, id: string, need: 'read' | 'write') {
  const s = await prisma.trainingSession.findUnique({ where: { id }, select: { ...sessionSelect, sportId: true } });
  if (!s) throw notFound('Session not found');
  const access: SportAccess = await sportAccess(user, s.sportId);
  if (user.role === 'ADMIN') access.write = false;
  if (!access.read) throw notFound('Session not found');
  if (need === 'write' && !access.write) throw forbidden('You can view this session but not change it');
  return { s, access };
}

// ───────── detail ─────────
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { s, access } = await loadSession(req.user!, idParam.parse(req.params.id), 'read');
    let myAttendance: AttendanceStatus | null = null;
    if (req.user!.role === 'STUDENT') {
      const studentId = await studentIdOf(req.user!);
      if (studentId) myAttendance = (await prisma.attendanceRecord.findUnique({ where: { sessionId_studentId: { sessionId: s.id, studentId } } }))?.status ?? null;
    }
    res.json({
      id: s.id, title: s.title, type: s.type, venue: s.venue, startsAt: s.startsAt, endsAt: s.endsAt, plan: s.plan, notes: s.notes,
      sport: s.sport, coachName: s.coach.user.fullName, attendanceMarked: s._count.attendance,
      canManage: access.write, myAttendance,
    });
  }),
);

// ───────── edit / delete ─────────
const patchSchema = z.object({
  type: z.nativeEnum(SessionType).optional(),
  title: z.string().trim().min(3).max(120).optional(),
  venue: z.string().trim().max(120).nullable().optional(),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().optional(),
  plan: z.string().trim().max(4000).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const b = patchSchema.parse(req.body);
    const { s } = await loadSession(req.user!, idParam.parse(req.params.id), 'write');
    const start = b.startsAt ?? s.startsAt;
    const end = b.endsAt ?? s.endsAt;
    if (end <= start) throw badRequest('endsAt must be after startsAt');
    if (end.getTime() - start.getTime() > MAX_DURATION_MS) throw badRequest('A session cannot be longer than 12 hours');

    const updated = await prisma.trainingSession.update({ where: { id: s.id }, data: b, select: sessionSelect });
    await audit(prisma, { action: 'session.update', entityType: 'TrainingSession', entityId: s.id, req });
    res.json(updated);
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { s } = await loadSession(req.user!, idParam.parse(req.params.id), 'write');
    if (s._count.attendance > 0) throw conflict('Attendance has already been recorded, so this session cannot be deleted');
    await prisma.trainingSession.delete({ where: { id: s.id } });
    await audit(prisma, { action: 'session.delete', entityType: 'TrainingSession', entityId: s.id, req });
    res.status(204).end();
  }),
);

// ───────── attendance ─────────
async function buildRoster(s: { id: string; sportId: string; startsAt: Date }) {
  const year = await yearFor(s.startsAt);
  if (!year) throw conflict('No academic year covers this session date');

  const [enrolled, records] = await Promise.all([
    prisma.sportEnrollment.findMany({
      where: { sportId: s.sportId, academicYearId: year.id, status: 'ACTIVE' },
      select: { student: { select: { id: true, registerNo: true, user: { select: { fullName: true } } } } },
    }),
    prisma.attendanceRecord.findMany({ where: { sessionId: s.id } }),
  ]);

  const people = new Map<string, { registerNo: string; fullName: string; inactive: boolean }>();
  for (const e of enrolled) people.set(e.student.id, { registerNo: e.student.registerNo, fullName: e.student.user.fullName, inactive: false });

  // Keep students who were marked and later left the roster, so their records are not hidden
  const missing = records.filter((r) => !people.has(r.studentId)).map((r) => r.studentId);
  if (missing.length) {
    const extra = await prisma.studentProfile.findMany({ where: { id: { in: missing } }, select: { id: true, registerNo: true, user: { select: { fullName: true } } } });
    for (const e of extra) people.set(e.id, { registerNo: e.registerNo, fullName: e.user.fullName, inactive: true });
  }

  // Approved applications covering the session day suggest EXCUSED. The kind is deliberately coarse:
  // coaches learn "on duty" or "leave", never that a leave was medical.
  const dayStart = istDayStart(s.startsAt);
  const ids = [...people.keys()];
  const approved = ids.length
    ? await prisma.application.findMany({
        where: { status: 'APPROVED', studentId: { in: ids }, fromDate: { lte: dayStart }, toDate: { gte: dayStart } },
        select: { studentId: true, type: true },
      })
    : [];
  const hint = new Map<string, 'ON_DUTY' | 'LEAVE'>();
  for (const a of approved) {
    if (a.type === 'ON_DUTY') hint.set(a.studentId, 'ON_DUTY');
    else if (!hint.has(a.studentId)) hint.set(a.studentId, 'LEAVE');
  }

  const rec = new Map(records.map((r) => [r.studentId, r]));
  return [...people.entries()]
    .sort((a, b) => a[1].fullName.localeCompare(b[1].fullName))
    .map(([studentId, p]) => ({
      studentId, registerNo: p.registerNo, fullName: p.fullName, inactive: p.inactive,
      status: rec.get(studentId)?.status ?? null,
      remarks: rec.get(studentId)?.remarks ?? null,
      leaveHint: hint.get(studentId) ?? null,
    }));
}

async function attendancePayload(s: Awaited<ReturnType<typeof loadSession>>['s'], access: SportAccess) {
  return {
    session: { id: s.id, title: s.title, type: s.type, startsAt: s.startsAt, endsAt: s.endsAt, venue: s.venue, sport: s.sport },
    canEdit: access.write,
    markingOpensAt: new Date(s.startsAt.getTime() - MARKING_LEAD_MS),
    roster: await buildRoster(s),
  };
}

router.get(
  '/:id/attendance',
  asyncHandler(async (req, res) => {
    if (req.user!.role === 'STUDENT') throw forbidden();
    const { s, access } = await loadSession(req.user!, idParam.parse(req.params.id), 'read');
    res.json(await attendancePayload(s, access));
  }),
);

const putSchema = z.object({
  records: z
    .array(z.object({
      studentId: z.string().uuid(),
      status: z.nativeEnum(AttendanceStatus),
      remarks: z.string().trim().max(200).optional(),
    }))
    .min(1)
    .max(300),
});

router.put(
  '/:id/attendance',
  asyncHandler(async (req, res) => {
    const { records } = putSchema.parse(req.body);
    if (new Set(records.map((r) => r.studentId)).size !== records.length) throw badRequest('Each student can appear only once');

    const { s, access } = await loadSession(req.user!, idParam.parse(req.params.id), 'write');
    const opens = new Date(s.startsAt.getTime() - MARKING_LEAD_MS);
    if (new Date() < opens) throw conflict(`Attendance opens at ${fmtIST(opens)}`);

    const roster = await buildRoster(s);
    const allowed = new Set(roster.map((r) => r.studentId));
    const outside = records.filter((r) => !allowed.has(r.studentId));
    if (outside.length) throw badRequest(`${outside.length} student(s) are not enrolled in this sport for this academic year`);

    const before = new Map(roster.map((r) => [r.studentId, r.status]));
    const newlyAbsent = records.filter((r) => r.status === 'ABSENT' && before.get(r.studentId) !== 'ABSENT').map((r) => r.studentId);

    await prisma.$transaction(async (tx) => {
      const now = new Date();
      for (const r of records) {
        await tx.attendanceRecord.upsert({
          where: { sessionId_studentId: { sessionId: s.id, studentId: r.studentId } },
          update: { status: r.status, remarks: r.remarks || null, markedById: req.user!.id, markedAt: now },
          create: { sessionId: s.id, studentId: r.studentId, status: r.status, remarks: r.remarks || null, markedById: req.user!.id },
        });
      }
      if (newlyAbsent.length) {
        const profiles = await tx.studentProfile.findMany({ where: { id: { in: newlyAbsent } }, select: { userId: true } });
        await notifyMany(tx, profiles.map((p) => p.userId), {
          type: 'TRAINING_SCHEDULE',
          title: 'Marked absent',
          body: `You were marked absent for ${s.title} (${s.sport.name}) on ${fmtIST(s.startsAt)}. If this is wrong, talk to your coach.`,
          link: '/my-sports',
        });
      }
      const tally = records.reduce<Record<string, number>>((t, r) => ({ ...t, [r.status]: (t[r.status] ?? 0) + 1 }), {});
      await audit(tx, { action: 'attendance.save', entityType: 'TrainingSession', entityId: s.id, metadata: tally, req });
    });

    res.json(await attendancePayload(s, access));
  }),
);

export default router;
