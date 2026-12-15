import { useState } from 'react';
import { fmtDate, fmtDuration, fmtKg } from '../lib/format';
import type { ExerciseProgress, SessionPoint } from '../lib/types';
import { LineChart } from './LineChart';
import { cx } from './ui';

interface Metric { id: string; label: string; pick: (s: SessionPoint) => number | null; format: (n: number) => string }
const kg = (n: number) => fmtKg(Math.round(n * 10) / 10);

function metricsFor(e: ExerciseProgress): Metric[] {
  const m: Metric[] = [];
  if (e.tracksWeight) m.push({ id: 'top', label: 'Top set weight', pick: (s) => s.topWeightKg, format: kg });
  if (e.tracksWeight && e.tracksReps) {
    m.push({ id: 'e1rm', label: 'Estimated 1-rep max', pick: (s) => s.est1RM, format: kg });
    m.push({ id: 'vol', label: 'Total volume', pick: (s) => s.volumeKg, format: (n) => `${Math.round(n)} kg` });
  }
  if (!e.tracksWeight && e.tracksReps) m.push({ id: 'reps', label: 'Total reps', pick: (s) => s.totalReps, format: (n) => `${Math.round(n)}` });
  if (e.tracksDuration) m.push({ id: 'dur', label: 'Best duration', pick: (s) => s.bestDurationSec, format: (n) => fmtDuration(Math.round(n)) });
  if (e.tracksDistance) m.push({ id: 'dist', label: 'Best distance', pick: (s) => s.bestDistanceM, format: (n) => (n >= 1000 ? `${(n / 1000).toFixed(2)} km` : `${Math.round(n)} m`) });
  return m;
}

export function ProgressPanel({ progress }: { progress: ExerciseProgress[] }) {
  const [selected, setSelected] = useState(progress[0]?.exerciseId ?? '');
  const [metricId, setMetricId] = useState('');
  if (progress.length === 0) return <p className="text-sm text-muted">No sets have been logged yet. Progress appears here after the first completed session.</p>;

  const ex = progress.find((p) => p.exerciseId === selected) ?? progress[0];
  const metrics = metricsFor(ex);
  const metric = metrics.find((m) => m.id === metricId) ?? metrics[0];
  const points = ex.sessions.flatMap((s) => { const v = metric.pick(s); return v === null ? [] : [{ at: s.date, y: v }]; });
  const first = points[0]?.y, last = points[points.length - 1]?.y;
  const change = points.length > 1 ? last - first : null;

  return (
    <div className="grid gap-6 md:grid-cols-[240px_1fr]">
      <ul className="divide-y divide-line self-start rounded-lg border border-line bg-white" aria-label="Exercises">
        {progress.map((p) => (
          <li key={p.exerciseId}>
            <button onClick={() => { setSelected(p.exerciseId); setMetricId(''); }} aria-pressed={p.exerciseId === ex.exerciseId}
              className={cx('block w-full px-4 py-3 text-left hover:bg-pitch-soft', p.exerciseId === ex.exerciseId && 'bg-pitch-soft')}>
              <span className="block font-semibold">{p.name}</span>
              <span className="text-xs text-muted">{p.sessions.length} session{p.sessions.length > 1 ? 's' : ''}</span>
            </button>
          </li>
        ))}
      </ul>

      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xl">{ex.name}</h3>
          {metrics.length > 1 && (
            <select className="rounded-md border border-line bg-white px-3 py-1.5 text-sm" aria-label="Measure" value={metric.id} onChange={(e) => setMetricId(e.target.value)}>
              {metrics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          )}
        </div>
        {points.length === 0 ? <p className="text-sm text-muted">No {metric.label.toLowerCase()} recorded for this exercise.</p> : (
          <>
            <div className="rounded-lg border border-line bg-white p-3">
              <LineChart points={points} format={metric.format} label={`${ex.name}, ${metric.label.toLowerCase()} over ${points.length} sessions`} />
            </div>
            <p className="mt-2 text-sm">
              {points.length === 1 ? `${metric.label}: ${metric.format(last)} (one session so far).`
                : `${metric.label} went from ${metric.format(first)} to ${metric.format(last)} over ${points.length} sessions`}
              {change !== null && change !== 0 && <span className={change > 0 ? ' font-semibold text-pitch' : ' font-semibold text-brick'}>{` (${change > 0 ? '+' : '−'}${metric.format(Math.abs(change))})`}</span>}
              {change !== null && '.'}
            </p>
          </>
        )}
        <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {ex.best.weightKg !== null && <div><dt className="text-muted">Heaviest set</dt><dd className="font-semibold">{fmtKg(ex.best.weightKg)}{ex.best.weightDate && `, ${fmtDate(ex.best.weightDate)}`}</dd></div>}
          {ex.best.est1RM !== null && <div><dt className="text-muted">Best estimated 1-rep max</dt><dd className="font-semibold">{kg(ex.best.est1RM)}{ex.best.est1RMDate && `, ${fmtDate(ex.best.est1RMDate)}`}</dd></div>}
          {ex.best.durationSec !== null && <div><dt className="text-muted">Longest duration</dt><dd className="font-semibold">{fmtDuration(ex.best.durationSec)}</dd></div>}
          {ex.best.distanceM !== null && <div><dt className="text-muted">Longest distance</dt><dd className="font-semibold">{ex.best.distanceM >= 1000 ? `${(ex.best.distanceM / 1000).toFixed(2)} km` : `${Math.round(ex.best.distanceM)} m`}</dd></div>}
        </dl>
        {ex.tracksWeight && ex.tracksReps && <p className="mt-3 text-xs text-muted">Estimated 1-rep max uses the Epley formula on sets of 1 to 12 reps. Treat it as a guide, not a test result.</p>}
      </div>
    </div>
  );
}
