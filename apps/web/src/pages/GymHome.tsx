import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Pagination } from '../components/Pagination';
import { Empty, ErrorNote, Loading, PageHeader, cx, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { fmtDate, fmtTime } from '../lib/format';
import type { GymAthleteRow, GymSessionRow, Paged } from '../lib/types';

export function TodaysGym() {
  const q = useQuery({
    queryKey: ['gym', 'today'],
    queryFn: () => {
      const a = new Date(); a.setHours(0, 0, 0, 0);
      const b = new Date(a); b.setDate(b.getDate() + 1);
      return api<Paged<GymSessionRow>>('/gym/sessions', { query: { from: a.toISOString(), to: b.toISOString(), order: 'asc', pageSize: 50 } });
    },
  });
  const now = Date.now();
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-xl">Today’s sessions</h2>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorNote error={q.error} /> : !q.data?.items.length ? <p className="text-sm text-muted">No gym sessions are scheduled for today.</p> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {q.data.items.map((s) => {
            const state = s.completedAt ? ['Completed', 'text-pitch'] : new Date(s.scheduledAt).getTime() < now ? ['Not logged yet', 'text-whistle-ink'] : ['Scheduled', 'text-muted'];
            return (
              <li key={s.id}>
                <Link to={`/gym/sessions/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-pitch-soft">
                  <span><span className="block font-semibold">{fmtTime(s.scheduledAt)}, {s.athlete.name}</span><span className="text-sm text-muted">{s.athlete.registerNo}{s.planTitle ? `, ${s.planTitle}` : ''}</span></span>
                  <span className={cx('text-sm font-semibold', state[1])}>{state[0]}{s.setCount > 0 && !s.completedAt ? `, ${s.setCount} sets saved` : ''}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function GymHome() {
  const { user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') ?? '';
  const mine = sp.get('mine') === '1';
  const page = Number(sp.get('page') ?? 1);
  const isTrainer = user!.role === 'GYM_TRAINER';
  const canSchedule = isTrainer || user!.role === 'DIRECTOR';

  const [text, setText] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => text !== q && set({ q: text, page: '' }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  function set(patch: Record<string, string>) {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setSp(next, { replace: true });
  }

  const list = useQuery({
    queryKey: ['gym', 'athletes', { q, mine, page }],
    queryFn: () => api<Paged<GymAthleteRow>>('/gym/athletes', { query: { q, mine: mine ? 'true' : 'false', page, pageSize: 20 } }),
    placeholderData: (p) => p,
  });

  return (
    <>
      <PageHeader title={isTrainer ? 'Athletes' : 'Gym'} />
      {canSchedule && <TodaysGym />}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input className={cx(inputCls, 'max-w-sm flex-1')} type="search" placeholder="Search by name or register number" aria-label="Search athletes" value={text} onChange={(e) => setText(e.target.value)} />
        {isTrainer && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#0054A6]" checked={mine} onChange={(e) => set({ mine: e.target.checked ? '1' : '', page: '' })} />Only athletes I’ve planned for</label>}
      </div>

      {list.isLoading ? <Loading /> : list.isError ? <ErrorNote error={list.error} /> : !list.data?.items.length ? (
        <Empty title={q || mine ? 'No athletes match' : 'No athletes to show'}>{q || mine ? 'Clear the search or the filter.' : 'Athletes appear here once they are enrolled in a sport for the current academic year.'}</Empty>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-line bg-chalk text-muted"><tr><th className="px-4 py-3 font-semibold">Athlete</th><th className="px-4 py-3 font-semibold">Sports</th><th className="px-4 py-3 font-semibold">Current plan</th><th className="px-4 py-3 font-semibold">Last session</th></tr></thead>
              <tbody className="divide-y divide-line">
                {list.data.items.map((a) => (
                  <tr key={a.id} className="hover:bg-pitch-soft">
                    <td className="px-4 py-3"><Link to={`/gym/athletes/${a.id}`} className="font-semibold text-pitch hover:underline">{a.name}</Link><span className="block text-xs text-muted">{a.registerNo}, {a.program}</span></td>
                    <td className="px-4 py-3">{a.sports.join(', ')}</td>
                    <td className="px-4 py-3">{a.activePlan ?? <span className="text-muted">No active plan</span>}</td>
                    <td className="px-4 py-3 text-muted">{a.lastSession ? fmtDate(a.lastSession) : 'None yet'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onChange={(p) => set({ page: String(p) })} />
        </>
      )}
    </>
  );
}
