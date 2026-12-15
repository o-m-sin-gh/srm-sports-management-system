import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { MedalBadge } from '../components/medals';
import { Empty, ErrorNote, Loading, cx } from '../components/ui';
import { api } from '../lib/api';
import { ENROLLMENT_LABEL, LEVEL_LABEL, fmtDate } from '../lib/format';
import type { AthleteIntel } from '../lib/types';

export default function AthleteProfile() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['intel', 'athlete', id], queryFn: () => api<AthleteIntel>(`/intelligence/athletes/${id}`) });
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <><Link to="/intelligence" className="text-sm font-semibold text-pitch">Back to intelligence</Link><div className="mt-4"><ErrorNote error={q.error} /></div></>;
  const { athlete: a, medals, enrollments, attendance, entries, achievements } = q.data;

  return (
    <>
      <Link to="/intelligence" className="text-sm font-semibold text-pitch">Back to intelligence</Link>
      <div className="mb-8 mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl">{a.fullName}</h1>
          <p className="mt-1 text-sm text-muted">{a.registerNo}, {a.program} {a.department}, year {a.yearOfStudy}</p>
        </div>
        <dl className="flex gap-6">
          {([['Gold', medals.gold], ['Silver', medals.silver], ['Bronze', medals.bronze]] as const).map(([l, n]) => (
            <div key={l}><dd className="font-display text-4xl font-semibold leading-none">{n}</dd><dt className="mt-1 text-sm text-muted">{l}</dt></div>
          ))}
        </dl>
      </div>

      <div className="grid gap-10 md:grid-cols-2">
        <section>
          <h2 className="mb-3 text-xl">Sports and attendance</h2>
          {enrollments.length === 0 ? <p className="text-sm text-muted">No enrollments in the sports you can see.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {enrollments.map((e) => {
                const att = attendance.find((x) => x.sport === e.sport);
                return (
                  <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span><span className="block font-semibold">{e.sport}</span><span className="text-sm text-muted">{[e.year, e.position, ENROLLMENT_LABEL[e.status]].filter(Boolean).join(', ')}</span></span>
                    <span className="text-right text-sm">
                      {att && att.percentage !== null ? <><span className={cx('block font-display text-2xl font-semibold', att.percentage < 75 && 'text-brick')}>{att.percentage}%</span><span className="text-muted">attendance, all years</span></> : <span className="text-muted">No attendance yet</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section>
          <h2 className="mb-3 text-xl">Achievements</h2>
          {achievements.length === 0 ? <p className="text-sm text-muted">No verified achievements yet.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {achievements.map((x) => <li key={x.id} className="px-4 py-3"><span className="block font-semibold">{x.title}</span><span className="text-sm text-muted">{fmtDate(x.achievedOn)}</span></li>)}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-10">
        <h2 className="mb-3 text-xl">Competition history</h2>
        {entries.length === 0 ? <Empty title="No competition entries" /> : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-line bg-chalk text-muted"><tr><th className="px-4 py-3 font-semibold">Competition</th><th className="px-3 py-3 font-semibold">Event and team</th><th className="px-3 py-3 font-semibold">Rank</th><th className="px-3 py-3 font-semibold">Result</th><th className="px-3 py-3 font-semibold">Score</th></tr></thead>
              <tbody className="divide-y divide-line">
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-3"><Link to={`/competitions/${e.competition.id}?tab=results`} className="font-semibold text-pitch hover:underline">{e.competition.name}</Link><span className="block text-xs text-muted">{e.competition.sport.name}, {LEVEL_LABEL[e.competition.level]}, {fmtDate(e.competition.startDate)}</span></td>
                    <td className="px-3 py-3 text-muted">{[e.eventName, e.teamName].filter(Boolean).join(', ') || '–'}</td>
                    {e.result?.verified ? (
                      <><td className="px-3 py-3">{e.result.rank ?? '–'}</td><td className="px-3 py-3"><MedalBadge medal={e.result.medal ?? 'NONE'} /></td><td className="px-3 py-3">{e.result.score ?? '–'}</td></>
                    ) : (
                      <td colSpan={3} className="px-3 py-3 text-muted">{e.result ? 'Result awaiting verification' : 'No result recorded'}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
