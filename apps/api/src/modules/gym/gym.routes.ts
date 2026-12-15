import { Router } from 'express';
import { z } from 'zod';
import { Prisma, Role } from '@prisma/client';
import { audit } from '../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { notifyMany } from '../../lib/notify';
import { prisma } from '../../lib/prisma';
import { fmtIST } from '../../lib/time';
import { asyncHandler, authenticate, requireRole } from '../../middleware/auth';
import { staffOf, type U } from '../common/access';
import { athleteAccess, athleteScope, requireAthlete } from './access';
import { athleteGymView } from './view';

const router = Router();
router.use(authenticate);
const idParam = z.string().uuid();
const num = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d.toString()));
const STAFF: Role[] = ['GYM_TRAINER', 'DIRECTOR'];
const VIEWERS: Role[] = ['GYM_TRAINER', 'DIRECTOR', 'HOD', 'COACH'];

async function myStaffId(user: U) {
  const s = await staffOf(user.id);
  if (!s) throw forbidden('No staff profile is linked to this account');
  return s.id;
}

// ═════════ exercise library (shared; edited by its creator or the Director) ═════════
const exFields = {
  name: z.string().trim().min(2).max(80),
  muscleGroup: z.string().trim().max(40).nullable().optional(),
  equipment: z.string().trim().max(60).nullable().optional(),
  tracksWeight: z.boolean(), tracksReps: z.boolean(), tracksDuration: z.boolean(), tracksDistance: z.boolean(),
};
const atLeastOne = (d: { tracksWeight?: boolean; tracksReps?: boolean; tracksDuration?: boolean; tracksDistance?: boolean }) =>
  !!(d.tracksWeight || d.tracksReps || d.tracksDuration || d.tracksDistance);

router.get(
  '/exercises',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const q = z.object({ q: z.string().trim().max(80).optional(), muscleGroup: z.string().trim().max(40).optional(), includeArchived: z.enum(['true', 'false']).default('false') }).parse(req.query);
    const me = await myStaffId(req.user!);
    const items = await prisma.exercise.findMany({
      where: {
        ...(q.includeArchived === 'true' ? {} : { isArchived: false }),
        ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
        ...(q.muscleGroup ? { muscleGroup: { equals: q.muscleGroup, mode: 'insensitive' } } : {}),
      },
      orderBy: { name: 'asc' },
      select: {
        id: true, name: true, muscleGroup: true, equipment: true, isArchived: true, createdById: true,
        tracksWeight: true, tracksReps: true, tracksDuration: true, tracksDistance: true,
        createdBy: { select: { user: { select: { fullName: true } } } }, _count: { select: { setLogs: true, planItems: true } },
      },
    });
    res.json({
      items: items.map((e) => ({
        id: e.id, name: e.name, muscleGroup: e.muscleGroup, equipment: e.equipment, isArchived: e.isArchived,
        tracksWeight: e.tracksWeight, tracksReps: e.tracksReps, tracksDuration: e.tracksDuration, tracksDistance: e.tracksDistance,
        createdBy: e.createdBy.user.fullName, timesLogged: e._count.setLogs, inPlans: e._count.planItems,
        canEdit: req.user!.role === 'DIRECTOR' || e.createdById === me,
      })),
    });
  }),
);

async function assertUniqueName(name: string, exceptId?: string) {
  const dup = await prisma.exercise.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (dup) throw conflict('An exercise with this name already exists in the library');
}

router.post(
  '/exercises',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const b = z.object(exFields).refine(atLeastOne, { message: 'Track at least one measurement', path: ['tracksReps'] }).parse(req.body);
    await assertUniqueName(b.name);
    const ex = await prisma.exercise.create({ data: { ...b, muscleGroup: b.muscleGroup || null, equipment: b.equipment || null, createdById: await myStaffId(req.user!) } });
    await audit(prisma, { action: 'gym.exercise_create', entityType: 'Exercise', entityId: ex.id, req });
    res.status(201).json(ex);
  }),
);

router.patch(
  '/exercises/:id',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const b = z.object({ ...exFields, isArchived: z.boolean() }).partial().parse(req.body);
    const ex = await prisma.exercise.findUnique({ where: { id }, include: { _count: { select: { setLogs: true } } } });
    if (!ex) throw notFound('Exercise not found');
    if (req.user!.role !== 'DIRECTOR' && ex.createdById !== (await myStaffId(req.user!))) throw forbidden('Only the exercise’s creator or the Director can change it');

    const flags = ['tracksWeight', 'tracksReps', 'tracksDuration', 'tracksDistance'] as const;
    const changesMetrics = flags.some((f) => b[f] !== undefined && b[f] !== ex[f]);
    if (changesMetrics && ex._count.setLogs > 0) throw conflict('Sets have been logged for this exercise, so its measurements can no longer change. Archive it and create a new one instead.');
    if (!atLeastOne({ ...ex, ...b })) throw badRequest('Track at least one measurement');
    if (b.name) await assertUniqueName(b.name, id);

    const updated = await prisma.exercise.update({ where: { id }, data: b });
    await audit(prisma, { action: 'gym.exercise_update', entityType: 'Exercise', entityId: id, metadata: b, req });
    res.json(updated);
  }),
);

// ═════════ athletes ═════════
router.get(
  '/athletes',
  requireRole(...VIEWERS),
  asyncHandler(async (req, res) => {
    const f = z.object({
      q: z.string().trim().max(100).optional(), mine: z.enum(['true', 'false']).default('false'),
      page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20),
    }).parse(req.query);
    const scope = await athleteScope(req.user!);
    const me = f.mine === 'true' ? await myStaffId(req.user!) : null;
    const where: Prisma.StudentProfileWhereInput = {
      AND: [
        scope,
        f.q ? { OR: [{ registerNo: { contains: f.q, mode: 'insensitive' } }, { user: { fullName: { contains: f.q, mode: 'insensitive' } } }] } : {},
        me ? { workoutPlans: { some: { trainerId: me } } } : {},
      ],
    };
    const now = new Date();
    const [total, rows] = await Promise.all([
      prisma.studentProfile.count({ where }),
      prisma.studentProfile.findMany({
        where, orderBy: { user: { fullName: 'asc' } }, skip: (f.page - 1) * f.pageSize, take: f.pageSize,
        select: {
          id: true, registerNo: true, program: true, user: { select: { fullName: true } },
          enrollments: { where: { status: 'ACTIVE', academicYear: { isCurrent: true } }, select: { sport: { select: { name: true } } } },
          workoutPlans: { where: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] }, orderBy: { startDate: 'desc' }, take: 1, select: { title: true } },
          gymSessions: { where: { completedAt: { not: null } }, orderBy: { scheduledAt: 'desc' }, take: 1, select: { scheduledAt: true } },
        },
      }),
    ]);
    res.json({
      items: rows.map((r) => ({
        id: r.id, name: r.user.fullName, registerNo: r.registerNo, program: r.program, sports: r.enrollments.map((e) => e.sport.name),
        activePlan: r.workoutPlans[0]?.title ?? null, lastSession: r.gymSessions[0]?.scheduledAt ?? null,
      })),
      total, page: f.page, pageSize: f.pageSize,
    });
  }),
);

router.get(
  '/athletes/:id',
  requireRole(...VIEWERS),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const access = await requireAthlete(req.user!, id, 'read');
    const [athlete, view] = await Promise.all([
      prisma.studentProfile.findUniqueOrThrow({
        where: { id },
        select: {
          id: true, registerNo: true, program: true, department: true, yearOfStudy: true, user: { select: { fullName: true } },
          enrollments: { where: { status: 'ACTIVE', academicYear: { isCurrent: true } }, select: { sport: { select: { name: true } } } },
        },
      }),
      athleteGymView(id),
    ]);
    res.json({
      athlete: { id: athlete.id, name: athlete.user.fullName, registerNo: athlete.registerNo, program: athlete.program, department: athlete.department, yearOfStudy: athlete.yearOfStudy, sports: athlete.enrollments.map((e) => e.sport.name) },
      ...view, canEdit: access.write,
    });
  }),
);

// ═════════ workout plans ═════════
const itemSchema = z.object({
  exerciseId: z.string().uuid(),
  dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
  targetSets: z.number().int().min(1).max(20).nullable().optional(),
  targetReps: z.number().int().min(1).max(200).nullable().optional(),
  targetWeight: z.number().min(0).max(1000).nullable().optional(),
  restSeconds: z.number().int().min(0).max(900).nullable().optional(),
});
const planFields = z.object({
  title: z.string().trim().min(3).max(100),
  goal: z.string().trim().max(300).nullable().optional(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date().nullable().optional(),
  items: z.array(itemSchema).min(1).max(40),
});
const endAfterStart = (d: { startDate: Date; endDate?: Date | null }) => !d.endDate || d.endDate >= d.startDate;

async function checkExercises(ids: string[]) {
  const unique = [...new Set(ids)];
  const found = await prisma.exercise.findMany({ where: { id: { in: unique } }, select: { id: true, isArchived: true } });
  if (found.length !== unique.length) throw badRequest('One or more exercises do not exist');
  if (found.some((e) => e.isArchived)) throw badRequest('Archived exercises cannot be added to a plan');
}
const itemRows = (items: z.infer<typeof itemSchema>[]) =>
  items.map((i, idx) => ({ exerciseId: i.exerciseId, dayOfWeek: i.dayOfWeek ?? null, targetSets: i.targetSets ?? null, targetReps: i.targetReps ?? null, targetWeight: i.targetWeight ?? null, restSeconds: i.restSeconds ?? null, orderIndex: idx }));

router.post(
  '/plans',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const b = planFields.extend({ studentId: z.string().uuid() }).refine(endAfterStart, { message: 'endDate must be on or after startDate', path: ['endDate'] }).parse(req.body);
    await requireAthlete(req.user!, b.studentId, 'write');
    await checkExercises(b.items.map((i) => i.exerciseId));
    const trainerId = await myStaffId(req.user!);
    const student = await prisma.studentProfile.findUniqueOrThrow({ where: { id: b.studentId }, select: { userId: true } });

    const plan = await prisma.$transaction(async (tx) => {
      const p = await tx.workoutPlan.create({ data: { studentId: b.studentId, trainerId, title: b.title, goal: b.goal || null, startDate: b.startDate, endDate: b.endDate ?? null, items: { create: itemRows(b.items) } } });
      await notifyMany(tx, [student.userId], { type: 'TRAINING_SCHEDULE', title: 'New workout plan', body: `${b.title} has been added to your gym programme.`, link: '/my-gym' });
      await audit(tx, { action: 'gym.plan_create', entityType: 'WorkoutPlan', entityId: p.id, req });
      return p;
    });
    res.status(201).json({ id: plan.id });
  }),
);

async function loadPlan(user: U, id: string) {
  const p = await prisma.workoutPlan.findUnique({
    where: { id },
    select: {
      id: true, studentId: true, trainerId: true, title: true, goal: true, startDate: true, endDate: true,
      student: { select: { registerNo: true, user: { select: { fullName: true } } } },
      items: { orderBy: { orderIndex: 'asc' }, select: { id: true, exerciseId: true, dayOfWeek: true, targetSets: true, targetReps: true, targetWeight: true, restSeconds: true } },
      _count: { select: { sessions: true } },
    },
  });
  if (!p) throw notFound('Plan not found');
  const access = await athleteAccess(user, p.studentId);
  if (!access.read) throw notFound('Plan not found');
  const mine = user.role === 'DIRECTOR' || (access.write && p.trainerId === (await staffOf(user.id))?.id);
  return { p, canEdit: access.write && mine };
}

router.get(
  '/plans/:id',
  asyncHandler(async (req, res) => {
    const { p, canEdit } = await loadPlan(req.user!, idParam.parse(req.params.id));
    res.json({
      id: p.id, studentId: p.studentId, athlete: { name: p.student.user.fullName, registerNo: p.student.registerNo }, title: p.title, goal: p.goal, startDate: p.startDate, endDate: p.endDate,
      items: p.items.map((i) => ({ ...i, targetWeight: num(i.targetWeight) })), sessionCount: p._count.sessions, canEdit,
    });
  }),
);

router.put(
  '/plans/:id',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const b = planFields.refine(endAfterStart, { message: 'endDate must be on or after startDate', path: ['endDate'] }).parse(req.body);
    const { p, canEdit } = await loadPlan(req.user!, idParam.parse(req.params.id));
    if (!canEdit) throw forbidden('Only the plan’s trainer or the Director can edit it');
    await checkExercises(b.items.map((i) => i.exerciseId));
    await prisma.$transaction(async (tx) => {
      await tx.workoutPlan.update({ where: { id: p.id }, data: { title: b.title, goal: b.goal || null, startDate: b.startDate, endDate: b.endDate ?? null } });
      await tx.workoutPlanItem.deleteMany({ where: { planId: p.id } });
      await tx.workoutPlanItem.createMany({ data: itemRows(b.items).map((r) => ({ ...r, planId: p.id })) });
      await audit(tx, { action: 'gym.plan_update', entityType: 'WorkoutPlan', entityId: p.id, req });
    });
    res.status(204).end();
  }),
);

router.delete(
  '/plans/:id',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const { p, canEdit } = await loadPlan(req.user!, idParam.parse(req.params.id));
    if (!canEdit) throw forbidden('Only the plan’s trainer or the Director can delete it');
    if (p._count.sessions > 0) throw conflict('Sessions are linked to this plan. End it by setting an end date instead.');
    await prisma.workoutPlan.delete({ where: { id: p.id } });
    await audit(prisma, { action: 'gym.plan_delete', entityType: 'WorkoutPlan', entityId: p.id, req });
    res.status(204).end();
  }),
);

// ═════════ gym sessions ═════════
router.get(
  '/sessions',
  requireRole(...VIEWERS),
  asyncHandler(async (req, res) => {
    const f = z.object({
      from: z.coerce.date().optional(), to: z.coerce.date().optional(), studentId: z.string().uuid().optional(),
      status: z.enum(['scheduled', 'completed']).optional(), order: z.enum(['asc', 'desc']).default('asc'),
      page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(30),
    }).parse(req.query);
    const where: Prisma.GymSessionWhereInput = {
      AND: [
        { student: await athleteScope(req.user!) },
        f.studentId ? { studentId: f.studentId } : {},
        f.from || f.to ? { scheduledAt: { gte: f.from, lt: f.to } } : {},
        f.status === 'completed' ? { completedAt: { not: null } } : f.status === 'scheduled' ? { completedAt: null } : {},
      ],
    };
    const [total, items] = await Promise.all([
      prisma.gymSession.count({ where }),
      prisma.gymSession.findMany({
        where, orderBy: { scheduledAt: f.order }, skip: (f.page - 1) * f.pageSize, take: f.pageSize,
        select: { id: true, scheduledAt: true, completedAt: true, plan: { select: { title: true } }, student: { select: { id: true, registerNo: true, user: { select: { fullName: true } } } }, _count: { select: { sets: true } } },
      }),
    ]);
    res.json({
      items: items.map((s) => ({ id: s.id, scheduledAt: s.scheduledAt, completedAt: s.completedAt, planTitle: s.plan?.title ?? null, athlete: { id: s.student.id, name: s.student.user.fullName, registerNo: s.student.registerNo }, setCount: s._count.sets })),
      total, page: f.page, pageSize: f.pageSize,
    });
  }),
);

router.post(
  '/sessions',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const b = z.object({ studentId: z.string().uuid(), planId: z.string().uuid().nullable().optional(), scheduledAt: z.coerce.date(), notes: z.string().trim().max(500).optional() }).parse(req.body);
    await requireAthlete(req.user!, b.studentId, 'write');
    if (b.planId && !(await prisma.workoutPlan.findFirst({ where: { id: b.planId, studentId: b.studentId }, select: { id: true } }))) throw badRequest('That plan does not belong to this athlete');
    const student = await prisma.studentProfile.findUniqueOrThrow({ where: { id: b.studentId }, select: { userId: true } });

    const s = await prisma.$transaction(async (tx) => {
      const created = await tx.gymSession.create({ data: { studentId: b.studentId, planId: b.planId ?? null, scheduledAt: b.scheduledAt, notes: b.notes || null } });
      await notifyMany(tx, [student.userId], { type: 'TRAINING_SCHEDULE', title: 'Gym session scheduled', body: `Your gym session is on ${fmtIST(b.scheduledAt)}.`, link: `/gym/sessions/${created.id}` });
      await audit(tx, { action: 'gym.session_create', entityType: 'GymSession', entityId: created.id, req });
      return created;
    });
    res.status(201).json({ id: s.id });
  }),
);

async function loadSession(user: U, id: string) {
  const s = await prisma.gymSession.findUnique({
    where: { id },
    select: {
      id: true, studentId: true, scheduledAt: true, completedAt: true, durationMin: true, notes: true,
      student: { select: { registerNo: true, user: { select: { fullName: true } } } },
      plan: { select: { id: true, title: true, items: { orderBy: { orderIndex: 'asc' }, select: { id: true, exerciseId: true, dayOfWeek: true, targetSets: true, targetReps: true, targetWeight: true, restSeconds: true } } } },
      sets: { orderBy: [{ exerciseId: 'asc' }, { setNumber: 'asc' }], select: { exerciseId: true, setNumber: true, reps: true, weightKg: true, durationSec: true, distanceM: true } },
    },
  });
  if (!s) throw notFound('Session not found');
  const access = await athleteAccess(user, s.studentId);
  if (!access.read) throw notFound('Session not found');
  return { s, access };
}

router.get(
  '/sessions/:id',
  asyncHandler(async (req, res) => {
    const { s, access } = await loadSession(req.user!, idParam.parse(req.params.id));
    const exIds = [...new Set([...s.sets.map((x) => x.exerciseId), ...(s.plan?.items.map((i) => i.exerciseId) ?? [])])];
    const exercises = await prisma.exercise.findMany({ where: { id: { in: exIds } }, select: { id: true, name: true, muscleGroup: true, tracksWeight: true, tracksReps: true, tracksDuration: true, tracksDistance: true } });
    res.json({
      id: s.id, studentId: s.studentId, athlete: { name: s.student.user.fullName, registerNo: s.student.registerNo },
      scheduledAt: s.scheduledAt, completedAt: s.completedAt, durationMin: s.durationMin, notes: s.notes,
      plan: s.plan && { id: s.plan.id, title: s.plan.title, items: s.plan.items.map((i) => ({ ...i, targetWeight: num(i.targetWeight) })) },
      exercises,
      sets: s.sets.map((x) => ({ exerciseId: x.exerciseId, setNumber: x.setNumber, reps: x.reps, weightKg: num(x.weightKg), durationSec: x.durationSec, distanceM: num(x.distanceM) })),
      canEdit: access.write,
    });
  }),
);

router.patch(
  '/sessions/:id',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const b = z.object({ scheduledAt: z.coerce.date().optional(), planId: z.string().uuid().nullable().optional(), notes: z.string().trim().max(500).nullable().optional() }).parse(req.body);
    const { s, access } = await loadSession(req.user!, idParam.parse(req.params.id));
    if (!access.write) throw forbidden();
    if (s.completedAt) throw conflict('Completed sessions cannot be rescheduled');
    if (b.planId && !(await prisma.workoutPlan.findFirst({ where: { id: b.planId, studentId: s.studentId }, select: { id: true } }))) throw badRequest('That plan does not belong to this athlete');
    await prisma.gymSession.update({ where: { id: s.id }, data: b });
    await audit(prisma, { action: 'gym.session_update', entityType: 'GymSession', entityId: s.id, req });
    res.status(204).end();
  }),
);

router.delete(
  '/sessions/:id',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const { s, access } = await loadSession(req.user!, idParam.parse(req.params.id));
    if (!access.write) throw forbidden();
    if (s.sets.length > 0) throw conflict('Sets have been logged for this session, so it cannot be deleted');
    await prisma.gymSession.delete({ where: { id: s.id } });
    await audit(prisma, { action: 'gym.session_delete', entityType: 'GymSession', entityId: s.id, req });
    res.status(204).end();
  }),
);

// ───────── logging sets ─────────
const setSchema = z.object({
  exerciseId: z.string().uuid(),
  setNumber: z.number().int().min(1).max(50),
  reps: z.number().int().min(1).max(1000).nullable().optional(),
  weightKg: z.number().min(0).max(1000).nullable().optional(),
  durationSec: z.number().int().min(1).max(86_400).nullable().optional(),
  distanceM: z.number().min(0).max(500_000).nullable().optional(),
});

router.put(
  '/sessions/:id/log',
  requireRole(...STAFF),
  asyncHandler(async (req, res) => {
    const b = z.object({
      sets: z.array(setSchema).max(300), complete: z.boolean().optional(),
      durationMin: z.number().int().min(1).max(600).nullable().optional(), notes: z.string().trim().max(500).nullable().optional(),
    }).parse(req.body);
    const { s, access } = await loadSession(req.user!, idParam.parse(req.params.id));
    if (!access.write) throw forbidden();
    if (s.scheduledAt.getTime() > Date.now() + 12 * 3600_000) throw conflict('This session is more than 12 hours away. Log sets on the day.');

    const keys = b.sets.map((x) => `${x.exerciseId}|${x.setNumber}`);
    if (new Set(keys).size !== keys.length) throw badRequest('Each set number can appear only once per exercise');
    const exercises = await prisma.exercise.findMany({ where: { id: { in: [...new Set(b.sets.map((x) => x.exerciseId))] } } });
    const byId = new Map(exercises.map((e) => [e.id, e]));

    // Every value must be a measurement the exercise tracks, and every set must record something
    for (const x of b.sets) {
      const e = byId.get(x.exerciseId);
      if (!e) throw badRequest('One or more exercises do not exist');
      const bad = (x.weightKg != null && !e.tracksWeight && 'weight') || (x.reps != null && !e.tracksReps && 'reps') || (x.durationSec != null && !e.tracksDuration && 'duration') || (x.distanceM != null && !e.tracksDistance && 'distance');
      if (bad) throw badRequest(`${e.name} does not track ${bad}`);
      if (x.weightKg == null && x.reps == null && x.durationSec == null && x.distanceM == null) throw badRequest(`Set ${x.setNumber} of ${e.name} has no values`);
    }

    const completing = b.complete === true && !s.completedAt;
    await prisma.$transaction(async (tx) => {
      await tx.gymSetLog.deleteMany({ where: { sessionId: s.id } });
      if (b.sets.length) await tx.gymSetLog.createMany({ data: b.sets.map((x) => ({ sessionId: s.id, exerciseId: x.exerciseId, setNumber: x.setNumber, reps: x.reps ?? null, weightKg: x.weightKg ?? null, durationSec: x.durationSec ?? null, distanceM: x.distanceM ?? null })) });
      await tx.gymSession.update({
        where: { id: s.id },
        data: { recordedById: req.user!.id, durationMin: b.durationMin ?? undefined, notes: b.notes === undefined ? undefined : b.notes || null, completedAt: completing ? new Date() : undefined },
      });
      if (completing) {
        const st = await tx.studentProfile.findUniqueOrThrow({ where: { id: s.studentId }, select: { userId: true } });
        await notifyMany(tx, [st.userId], { type: 'TRAINING_SCHEDULE', title: 'Gym session recorded', body: `Your session on ${fmtIST(s.scheduledAt)} is logged: ${b.sets.length} sets.`, link: '/my-gym' });
      }
      await audit(tx, { action: 'gym.session_log', entityType: 'GymSession', entityId: s.id, metadata: { sets: b.sets.length, completed: completing }, req });
    });
    res.status(204).end();
  }),
);

export default router;
