// Pure progress calculations (no database access) so they can be tested directly.

export interface LogRow {
  sessionId: string; date: Date;
  reps: number | null; weightKg: number | null; durationSec: number | null; distanceM: number | null;
  exercise: { id: string; name: string; tracksWeight: boolean; tracksReps: boolean; tracksDuration: boolean; tracksDistance: boolean };
}
export interface SessionPoint {
  date: string; topWeightKg: number | null; repsAtTop: number | null; est1RM: number | null;
  volumeKg: number | null; totalReps: number | null; bestDurationSec: number | null; bestDistanceM: number | null;
}
export interface ExerciseProgress {
  exerciseId: string; name: string; tracksWeight: boolean; tracksReps: boolean; tracksDuration: boolean; tracksDistance: boolean;
  sessions: SessionPoint[];
  best: { weightKg: number | null; weightDate: string | null; est1RM: number | null; est1RMDate: string | null; durationSec: number | null; distanceM: number | null };
}

/** Epley estimate. Only meaningful for low-rep sets, so higher-rep sets are ignored. */
export const epley = (weightKg: number, reps: number) => (reps >= 1 && reps <= 12 ? weightKg * (1 + reps / 30) : null);
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const max = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? Math.max(...v) : null; };

export function computeProgress(logs: LogRow[], limit = 12): ExerciseProgress[] {
  const byExercise = new Map<string, LogRow[]>();
  for (const l of logs) byExercise.set(l.exercise.id, [...(byExercise.get(l.exercise.id) ?? []), l]);

  const out: ExerciseProgress[] = [];
  for (const rows of byExercise.values()) {
    const ex = rows[0].exercise;
    const bySession = new Map<string, LogRow[]>();
    for (const r of rows) bySession.set(r.sessionId, [...(bySession.get(r.sessionId) ?? []), r]);

    const sessions: SessionPoint[] = [...bySession.values()].map((sets) => {
      const weighted = sets.filter((s) => s.weightKg !== null);
      // Top set: heaviest weight, more reps breaks a tie
      const top = weighted.sort((a, b) => b.weightKg! - a.weightKg! || (b.reps ?? 0) - (a.reps ?? 0))[0];
      const est = max(sets.map((s) => (s.weightKg !== null && s.reps !== null ? epley(s.weightKg, s.reps) : null)));
      const volume = sets.filter((s) => s.weightKg !== null && s.reps !== null).reduce((t, s) => t + s.weightKg! * s.reps!, 0);
      const reps = sets.filter((s) => s.reps !== null);
      return {
        date: sets[0].date.toISOString(),
        topWeightKg: top ? r2(top.weightKg!) : null,
        repsAtTop: top?.reps ?? null,
        est1RM: est === null ? null : r1(est),
        volumeKg: weighted.some((s) => s.reps !== null) ? r2(volume) : null,
        totalReps: reps.length ? reps.reduce((t, s) => t + s.reps!, 0) : null,
        bestDurationSec: max(sets.map((s) => s.durationSec)),
        bestDistanceM: max(sets.map((s) => s.distanceM)),
      };
    }).sort((a, b) => a.date.localeCompare(b.date));

    const bestBy = (key: 'topWeightKg' | 'est1RM') => {
      const withVal = sessions.filter((s) => s[key] !== null);
      // Earliest session that reached the best value is the date it was set
      const best = withVal.reduce<SessionPoint | null>((b, s) => (!b || s[key]! > b[key]! ? s : b), null);
      return { value: best ? best[key] : null, date: best ? best.date : null };
    };
    const w = bestBy('topWeightKg'); const e = bestBy('est1RM');
    out.push({
      exerciseId: ex.id, name: ex.name, tracksWeight: ex.tracksWeight, tracksReps: ex.tracksReps, tracksDuration: ex.tracksDuration, tracksDistance: ex.tracksDistance,
      sessions,
      best: { weightKg: w.value, weightDate: w.date, est1RM: e.value, est1RMDate: e.date, durationSec: max(sessions.map((s) => s.bestDurationSec)), distanceM: max(sessions.map((s) => s.bestDistanceM)) },
    });
  }
  return out.sort((a, b) => b.sessions.length - a.sessions.length || a.name.localeCompare(b.name)).slice(0, limit);
}
