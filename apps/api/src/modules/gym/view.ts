import { prisma } from '../../lib/prisma';
import { computeProgress, type LogRow } from './progressCalc';

const num = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d.toString()));

/** Everything the athlete page and the student's own page show: plans, sessions and progress. */
export async function athleteGymView(studentId: string) {
  const now = new Date();
  const [plans, sessions, logs] = await Promise.all([
    prisma.workoutPlan.findMany({
      where: { studentId }, orderBy: { startDate: 'desc' },
      select: {
        id: true, title: true, goal: true, startDate: true, endDate: true, trainer: { select: { user: { select: { fullName: true } } } },
        items: {
          orderBy: { orderIndex: 'asc' },
          select: { id: true, dayOfWeek: true, targetSets: true, targetReps: true, targetWeight: true, restSeconds: true, exercise: { select: { id: true, name: true, muscleGroup: true, tracksWeight: true, tracksReps: true, tracksDuration: true, tracksDistance: true } } },
        },
      },
    }),
    prisma.gymSession.findMany({
      where: { studentId }, orderBy: { scheduledAt: 'desc' }, take: 60,
      select: { id: true, scheduledAt: true, completedAt: true, durationMin: true, notes: true, plan: { select: { id: true, title: true } }, _count: { select: { sets: true } } },
    }),
    prisma.gymSetLog.findMany({
      where: { session: { studentId } }, take: 20_000,
      select: {
        sessionId: true, reps: true, weightKg: true, durationSec: true, distanceM: true,
        exercise: { select: { id: true, name: true, tracksWeight: true, tracksReps: true, tracksDuration: true, tracksDistance: true } },
        session: { select: { scheduledAt: true } },
      },
    }),
  ]);

  const rows: LogRow[] = logs.map((l) => ({
    sessionId: l.sessionId, date: l.session.scheduledAt, reps: l.reps, weightKg: num(l.weightKg), durationSec: l.durationSec, distanceM: num(l.distanceM), exercise: l.exercise,
  }));

  const mapSession = (s: (typeof sessions)[number]) => ({
    id: s.id, scheduledAt: s.scheduledAt, completedAt: s.completedAt, durationMin: s.durationMin, notes: s.notes, plan: s.plan, setCount: s._count.sets,
  });
  return {
    plans: plans.map((p) => ({
      id: p.id, title: p.title, goal: p.goal, startDate: p.startDate, endDate: p.endDate, trainerName: p.trainer.user.fullName,
      active: p.startDate <= now && (!p.endDate || p.endDate >= now),
      items: p.items.map((i) => ({ id: i.id, dayOfWeek: i.dayOfWeek, targetSets: i.targetSets, targetReps: i.targetReps, targetWeight: num(i.targetWeight), restSeconds: i.restSeconds, exercise: i.exercise })),
    })),
    upcoming: sessions.filter((s) => !s.completedAt && s.scheduledAt >= now).sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()).map(mapSession),
    recent: sessions.filter((s) => s.completedAt || s.scheduledAt < now).slice(0, 30).map(mapSession),
    progress: computeProgress(rows),
  };
}
