import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Pagination } from '../components/Pagination';
import { Button, CompetitionStatusBadge, Empty, ErrorNote, Loading, PageHeader, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { COMP_STATUS_LABEL, LEVEL_LABEL, fmtRange } from '../lib/format';
import type { CompetitionSummary, Paged, SportSummary } from '../lib/types';

export default function Competitions() {
  const { user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? '';
  const level = sp.get('level') ?? '';
  const sportId = sp.get('sport') ?? '';
  const q = sp.get('q') ?? '';
  const page = Number(sp.get('page') ?? 1);
  const canCreate = ['DIRECTOR','ADMIN'].includes(user!.role) || user!.role === 'COACH';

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

  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: SportSummary[] }>('/sports') });
  const query = useQuery({
    queryKey: ['competitions', { status, level, sportId, q, page }],
    queryFn: () => api<Paged<CompetitionSummary>>('/competitions', { query: { status, level, sportId, q, page, pageSize: 15 } }),
    placeholderData: (prev) => prev,
  });
  const filtered = !!(status || level || sportId || q);

  return (
    <>
      <PageHeader title="Competitions">
        {canCreate && <Link to="/competitions/new"><Button>New competition</Button></Link>}
      </PageHeader>

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_170px_170px_170px]">
        <input className={inputCls} type="search" placeholder="Search by competition name" aria-label="Search competitions" value={text} onChange={(e) => setText(e.target.value)} />
        <select className={inputCls} aria-label="Filter by sport" value={sportId} onChange={(e) => set({ sport: e.target.value, page: '' })}>
          <option value="">All sports</option>
          {sports.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select className={inputCls} aria-label="Filter by level" value={level} onChange={(e) => set({ level: e.target.value, page: '' })}>
          <option value="">All levels</option>
          {Object.entries(LEVEL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className={inputCls} aria-label="Filter by status" value={status} onChange={(e) => set({ status: e.target.value, page: '' })}>
          <option value="">All statuses</option>
          {Object.entries(COMP_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      {query.isLoading ? <Loading /> : query.isError ? <ErrorNote error={query.error} /> : !query.data?.items.length ? (
        filtered ? <Empty title="No competitions match these filters" /> : <Empty title="No competitions yet">{canCreate ? 'Create the first competition to start tracking entries and results.' : undefined}</Empty>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line bg-chalk text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Competition</th>
                  <th className="px-4 py-3 font-semibold">Level</th>
                  <th className="px-4 py-3 font-semibold">Dates</th>
                  <th className="px-4 py-3 text-right font-semibold">Entries</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {query.data.items.map((c) => (
                  <tr key={c.id} className="hover:bg-pitch-soft">
                    <td className="px-4 py-3">
                      <Link to={`/competitions/${c.id}`} className="font-semibold text-pitch hover:underline">{c.name}</Link>
                      <span className="block text-xs text-muted">{c.sport.name}, {c.academicYear.label}{c.city ? `, ${c.city}` : ''}</span>
                    </td>
                    <td className="px-4 py-3">{LEVEL_LABEL[c.level]}</td>
                    <td className="px-4 py-3 text-muted">{fmtRange(c.startDate, c.endDate)}</td>
                    <td className="px-4 py-3 text-right font-display text-xl font-semibold">{c.entryCount}</td>
                    <td className="px-4 py-3"><CompetitionStatusBadge status={c.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={query.data.page} pageSize={query.data.pageSize} total={query.data.total} onChange={(p) => set({ page: String(p) })} />
        </>
      )}
    </>
  );
}
