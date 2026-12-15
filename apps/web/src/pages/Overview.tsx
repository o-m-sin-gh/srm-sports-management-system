import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { MedalCells, MedalHeads } from '../components/medals';
import { CompetitionStatusBadge, ErrorNote, Loading, cx } from '../components/ui';
import { api } from '../lib/api';
import { LEVEL_LABEL, fmtRange } from '../lib/format';
import type { Overview as Data } from '../lib/types';

const pct = (v: number | null) => (v === null ? '–' : `${v}%`);
/** Bars use 72% of the plot height at 100%, leaving room for the value label above the tallest bar. */
const BAR_SCALE = 0.72;
const weekLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

function WeeklyChart({ weekly, threshold }: { weekly: Data['weekly']; threshold: number }) {
  const any = weekly.some((w) => w.rate !== null);
  return (
    <section>
      <h2 className="mb-1 text-xl">Attendance, last 8 weeks</h2>
      <p className="mb-3 text-sm text-muted">Present and late out of all counted sessions. The line marks {threshold}%.</p>
      {!any ? <p className="text-sm text-muted">No attendance has been recorded in this period.</p> : (
        <ol className="relative flex h-44 items-end gap-2 rounded-lg border border-line bg-white px-4 pb-8 pt-6">
          <span className="pointer-events-none absolute left-4 right-4 border-t border-dashed border-brick/50" style={{ bottom: `calc(2rem + (100% - 3.5rem) * ${((threshold / 100) * BAR_SCALE).toFixed(4)})` }} aria-hidden />
          {weekly.map((w) => (
            <li key={w.weekStart} className="relative flex h-full flex-1 flex-col items-center justify-end">
              <span className="sr-only">Week of {weekLabel(w.weekStart)}: {w.rate === null ? 'no attendance recorded' : `${w.rate} percent`}, {w.sessions} sessions</span>
              <span className="mb-1 text-xs font-semibold tabular-nums" aria-hidden>{pct(w.rate)}</span>
              <span
                aria-hidden
                className={cx('w-full max-w-[44px] rounded-t', w.rate === null ? 'border border-dashed border-line' : w.rate < threshold ? 'bg-brick' : 'bg-pitch')}
                style={{ height: w.rate === null ? '6px' : `${Math.max(3, w.rate) * BAR_SCALE}%` }}
              />
              <span className="absolute -bottom-6 text-center text-[11px] leading-tight text-muted" aria-hidden>{weekLabel(w.weekStart)}<br />{w.sessions} sess.</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function Overview() {
  const q = useQuery({ queryKey: ['overview'], queryFn: () => api<Data>('/dashboard/overview'), refetchInterval: 120_000 });
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <div className="mb-8"><ErrorNote error={q.error} /></div>;
  const d = q.data;
  if (!d.year) return <p className="mb-8 rounded-md bg-whistle-soft px-4 py-3 text-sm text-whistle-ink">No current academic year is set, so the overview can’t be calculated yet.</p>;

  const kpis: [string, string | number][] = [
    ['Active athletes', d.kpis.activeAthletes],
    ['Sessions, last 30 days', d.kpis.sessions30d],
    ['Attendance, last 30 days', pct(d.kpis.attendanceRate30d)],
    [`Athletes below ${d.threshold}%`, d.kpis.belowThreshold],
    [`Medals, ${d.year.label}`, d.kpis.medals.total],
  ];

  return (
    <div className="mb-12">
      <section className="mb-8">
        <h2 className="mb-3 text-xl">Needs attention</h2>
        {d.attention.length === 0 ? <p className="text-sm text-muted">Nothing needs your attention right now.</p> : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
            {d.attention.map((a) => (
              <li key={a.id}>
                <Link to={a.link} className={cx('flex items-center justify-between gap-3 border-l-4 px-4 py-3 hover:bg-pitch-soft', a.tone === 'warn' ? 'border-whistle' : 'border-line')}>
                  <span>{a.text}</span><span className="shrink-0 text-sm font-semibold text-pitch">Open</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <dl className="mb-8 grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-white md:grid-cols-5 md:divide-x md:divide-line">
        {kpis.map(([label, value]) => (
          <div key={label} className="border-b border-line px-5 py-4 md:border-b-0">
            <dd className="font-display text-5xl font-semibold leading-none">{value}</dd>
            <dt className="mt-2 text-sm text-muted">{label}</dt>
          </div>
        ))}
      </dl>

      <div className="mb-10"><WeeklyChart weekly={d.weekly} threshold={d.threshold} /></div>

      <section className="mb-10">
        <h2 className="mb-3 text-xl">Sports</h2>
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line bg-chalk text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Sport</th><th className="px-3 py-3 text-right font-semibold">Athletes</th><th className="px-3 py-3 text-right font-semibold">Sessions, 30 days</th>
                <th className="px-3 py-3 text-right font-semibold">Attendance</th><th className="px-3 py-3 text-right font-semibold">Below {d.threshold}%</th><MedalHeads />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.sports.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3"><Link to={`/sports/${s.id}`} className="font-semibold text-pitch hover:underline">{s.name}</Link></td>
                  <td className="px-3 py-3 text-right tabular-nums">{s.athletes}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{s.sessions30d}</td>
                  <td className={cx('px-3 py-3 text-right tabular-nums', s.rate30d !== null && s.rate30d < d.threshold && 'font-semibold text-brick')}>{pct(s.rate30d)}</td>
                  <td className={cx('px-3 py-3 text-right tabular-nums', s.belowThreshold > 0 && 'font-semibold text-brick')}>{s.belowThreshold}</td>
                  <MedalCells c={s.medals} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="mb-10 grid gap-10 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 text-xl">Lowest attendance</h2>
          {d.lowAttendance.length === 0 ? <p className="text-sm text-muted">No athlete is below {d.threshold}% (athletes with fewer than 3 counted sessions are not flagged).</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {d.lowAttendance.map((a) => (
                <li key={`${a.studentId}-${a.sport}`}>
                  <Link to={`/intelligence/athletes/${a.studentId}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-pitch-soft">
                    <span><span className="block font-semibold">{a.name}</span><span className="text-sm text-muted">{a.sport}, {a.registerNo}</span></span>
                    <span className="text-right"><span className="block font-display text-2xl font-semibold text-brick">{a.percentage}%</span><span className="text-xs text-muted">{a.counted} sessions</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {d.kpis.belowThreshold > d.lowAttendance.length && <Link to={`/reports?report=attendance&below=${d.threshold}`} className="mt-2 inline-block text-sm font-semibold text-pitch">See all {d.kpis.belowThreshold} in the attendance report</Link>}
        </section>
        <section>
          <h2 className="mb-3 text-xl">Upcoming competitions</h2>
          {d.upcomingCompetitions.length === 0 ? <p className="text-sm text-muted">No competitions are scheduled.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {d.upcomingCompetitions.map((c) => (
                <li key={c.id}>
                  <Link to={`/competitions/${c.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-pitch-soft">
                    <span><span className="block font-semibold">{c.name}</span><span className="text-sm text-muted">{c.sport}, {LEVEL_LABEL[c.level]}, {fmtRange(c.startDate, c.endDate)}, {c.entries} entered</span></span>
                    <CompetitionStatusBadge status={c.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section>
        <h2 className="mb-1 text-xl">Coaches</h2>
        <p className="mb-3 text-sm text-muted">Activity over the last 30 days. A session counts as missing attendance if it has ended and nothing was recorded.</p>
        {d.staff.length === 0 ? <p className="text-sm text-muted">No coaches are assigned to these sports.</p> : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-line bg-chalk text-muted"><tr><th className="px-4 py-3 font-semibold">Coach</th><th className="px-3 py-3 font-semibold">Sports</th><th className="px-3 py-3 text-right font-semibold">Sessions</th><th className="px-3 py-3 text-right font-semibold">Missing attendance</th></tr></thead>
              <tbody className="divide-y divide-line">
                {d.staff.map((c) => (
                  <tr key={c.staffId}>
                    <td className="px-4 py-3 font-semibold">{c.name}</td>
                    <td className="px-3 py-3 text-muted">{c.sports.join(', ')}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{c.sessions30d}</td>
                    <td className={cx('px-3 py-3 text-right tabular-nums', c.missingAttendance > 0 && 'font-semibold text-brick')}>{c.missingAttendance}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
