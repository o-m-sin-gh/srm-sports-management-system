import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MedalBadge, MedalBar, MedalCells, MedalHeads } from '../components/medals';
import { Pagination } from '../components/Pagination';
import { Button, Empty, ErrorNote, Field, Loading, PageHeader, inputCls } from '../components/ui';
import { api, downloadFile } from '../lib/api';
import { LEVEL_LABEL, MEDAL_LABEL, fmtDate } from '../lib/format';
import type { CompetitionLevel, FlatResult, GroupRow, IntelSummary, Paged, SportSummary } from '../lib/types';

interface AcademicYear { id: string; label: string; isCurrent: boolean }

function GroupTable({ title, rows, labelOf }: { title: string; rows: GroupRow[]; labelOf?: (r: GroupRow) => string }) {
  const max = Math.max(0, ...rows.map((r) => r.medals.total));
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-xl">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-muted">Nothing matches the current filters.</p> : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="border-b border-line bg-chalk text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">{title.replace(/^Medals by /, '').replace(/^./, (c) => c.toUpperCase())}</th>
                <th className="px-3 py-3 text-right font-semibold">Competitions</th>
                <th className="px-3 py-3 text-right font-semibold">Athletes</th>
                <MedalHeads />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="px-4 py-3"><span className="font-semibold">{labelOf ? labelOf(r) : r.label}</span><MedalBar counts={r.medals} max={max} /></td>
                  <td className="px-3 py-3 text-right tabular-nums">{r.competitions}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{r.athletes}</td>
                  <MedalCells c={r.medals} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function Intelligence() {
  const [sp, setSp] = useSearchParams();
  const get = (k: string) => sp.get(k) ?? '';
  const page = Number(sp.get('page') ?? 1);
  const filters = {
    academicYearId: get('year'), sportId: get('sport'), level: get('level'), medal: get('medal'),
    from: get('from'), to: get('to'), q: get('q'), verifiedOnly: get('all') === '1' ? 'false' : 'true',
  };

  const [text, setText] = useState(get('q'));
  useEffect(() => {
    const t = setTimeout(() => text !== get('q') && set({ q: text, page: '' }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  function set(patch: Record<string, string>) {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (!('page' in patch)) next.delete('page');
    setSp(next, { replace: true });
  }

  const years = useQuery({ queryKey: ['academic-years'], queryFn: () => api<{ items: AcademicYear[] }>('/academic-years') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: SportSummary[] }>('/sports') });
  const summary = useQuery({ queryKey: ['intel', 'summary', filters], queryFn: () => api<IntelSummary>('/intelligence/summary', { query: filters }), placeholderData: (p) => p });
  const results = useQuery({ queryKey: ['intel', 'results', filters, page], queryFn: () => api<Paged<FlatResult>>('/intelligence/results', { query: { ...filters, page, pageSize: 20 } }), placeholderData: (p) => p });

  const [exportError, setExportError] = useState<unknown>(null);
  const [exporting, setExporting] = useState(false);
  async function exportCsv() {
    setExporting(true); setExportError(null);
    try { await downloadFile('/intelligence/results.csv', filters, 'competition-results.csv'); } catch (e) { setExportError(e); } finally { setExporting(false); }
  }
  const hasFilters = !!(filters.academicYearId || filters.sportId || filters.level || filters.medal || filters.from || filters.to || filters.q || get('all'));
  const s = summary.data;

  return (
    <>
      <PageHeader title="Competition intelligence" />

      <div className="mb-6 grid gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Academic year">
          <select className={inputCls} value={filters.academicYearId} onChange={(e) => set({ year: e.target.value })}>
            <option value="">All years</option>
            {years.data?.items.map((y) => <option key={y.id} value={y.id}>{y.label}{y.isCurrent ? ' (current)' : ''}</option>)}
          </select>
        </Field>
        <Field label="Sport">
          <select className={inputCls} value={filters.sportId} onChange={(e) => set({ sport: e.target.value })}>
            <option value="">All sports</option>
            {sports.data?.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label="Level">
          <select className={inputCls} value={filters.level} onChange={(e) => set({ level: e.target.value })}>
            <option value="">All levels</option>
            {Object.entries(LEVEL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Medal (results list)">
          <select className={inputCls} value={filters.medal} onChange={(e) => set({ medal: e.target.value })}>
            <option value="">Any result</option>
            {(['GOLD', 'SILVER', 'BRONZE'] as const).map((m) => <option key={m} value={m}>{MEDAL_LABEL[m]}</option>)}
          </select>
        </Field>
        <Field label="Competitions from"><input className={inputCls} type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} /></Field>
        <Field label="Competitions until"><input className={inputCls} type="date" min={filters.from} value={filters.to} onChange={(e) => set({ to: e.target.value })} /></Field>
        <Field label="Athlete"><input className={inputCls} type="search" placeholder="Name or register number" value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex flex-col justify-end gap-2">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#0054A6]" checked={get('all') === '1'} onChange={(e) => set({ all: e.target.checked ? '1' : '' })} />Include unverified results</label>
          {hasFilters && <button className="text-left text-sm font-semibold text-pitch" onClick={() => { setText(''); setSp({}, { replace: true }); }}>Clear all filters</button>}
        </div>
      </div>

      {summary.isLoading ? <Loading /> : summary.isError || !s ? <ErrorNote error={summary.error} /> : (
        <>
          {!s.verifiedOnly && <p className="mb-4 rounded-md bg-whistle-soft px-4 py-3 text-sm text-whistle-ink">These figures include results that have not been verified yet. Official tallies count verified results only.</p>}

          <dl className="mb-10 grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-white md:grid-cols-5 md:divide-x md:divide-line">
            {[
              ['Medals', s.totals.medals.total], ['Gold', s.totals.medals.gold], ['Silver', s.totals.medals.silver], ['Bronze', s.totals.medals.bronze], ['Competitions', s.totals.competitions],
            ].map(([label, value]) => (
              <div key={label} className="border-b border-line px-5 py-4 md:border-b-0">
                <dd className="font-display text-5xl font-semibold leading-none">{value}</dd>
                <dt className="mt-2 text-sm text-muted">{label}</dt>
              </div>
            ))}
          </dl>
          <p className="-mt-6 mb-10 text-sm text-muted">{s.totals.athletes} athletes entered, {s.totals.entries} entries. A team medal counts once for the university.</p>

          <GroupTable title="Medals by sport" rows={s.bySport} />
          <div className="grid gap-x-10 lg:grid-cols-2">
            <GroupTable title="Medals by level" rows={s.byLevel} labelOf={(r) => LEVEL_LABEL[r.key as CompetitionLevel] ?? r.label} />
            <GroupTable title="Medals by academic year" rows={s.byYear} />
          </div>

          <section className="mb-10">
            <h2 className="mb-1 text-xl">Top athletes</h2>
            <p className="mb-3 text-sm text-muted">Ranked by points: gold 3, silver 2, bronze 1.</p>
            {s.topAthletes.length === 0 ? <p className="text-sm text-muted">No medals match the current filters.</p> : (
              <div className="overflow-x-auto rounded-lg border border-line bg-white">
                <table className="w-full min-w-[620px] text-left text-sm">
                  <thead className="border-b border-line bg-chalk text-muted"><tr><th className="px-4 py-3 font-semibold">Athlete</th><th className="px-3 py-3 font-semibold">Sports</th><MedalHeads /><th className="px-3 py-3 text-right font-semibold">Points</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {s.topAthletes.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-3"><Link to={`/intelligence/athletes/${a.id}`} className="font-semibold text-pitch hover:underline">{a.name}</Link><span className="block text-xs text-muted">{a.registerNo}</span></td>
                        <td className="px-3 py-3 text-muted">{a.sports.join(', ')}</td>
                        <MedalCells c={a.medals} />
                        <td className="px-3 py-3 text-right font-display text-xl font-semibold tabular-nums">{a.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl">Results</h2>
          <Button variant="secondary" disabled={exporting} onClick={() => void exportCsv()}>{exporting ? 'Preparing…' : 'Export CSV'}</Button>
        </div>
        {exportError ? <div className="mb-3"><ErrorNote error={exportError} /></div> : null}
        {results.isLoading ? <Loading /> : results.isError ? <ErrorNote error={results.error} /> : !results.data?.items.length ? <Empty title="No results match these filters" /> : (
          <>
            <div className="overflow-x-auto rounded-lg border border-line bg-white">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-line bg-chalk text-muted">
                  <tr><th className="px-4 py-3 font-semibold">Competition</th><th className="px-3 py-3 font-semibold">Athlete</th><th className="px-3 py-3 font-semibold">Event and team</th><th className="px-3 py-3 font-semibold">Rank</th><th className="px-3 py-3 font-semibold">Medal</th><th className="px-3 py-3 font-semibold">Score</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {results.data.items.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3"><Link to={`/competitions/${r.competition.id}?tab=results`} className="font-semibold text-pitch hover:underline">{r.competition.name}</Link><span className="block text-xs text-muted">{r.sport}, {LEVEL_LABEL[r.competition.level]}, {fmtDate(r.competition.date)}</span></td>
                      <td className="px-3 py-3"><Link to={`/intelligence/athletes/${r.athlete.id}`} className="hover:underline">{r.athlete.name}</Link><span className="block text-xs text-muted">{r.athlete.registerNo}</span></td>
                      <td className="px-3 py-3 text-muted">{[r.eventName, r.teamName].filter(Boolean).join(', ') || '–'}</td>
                      <td className="px-3 py-3">{r.rank ?? '–'}</td>
                      <td className="px-3 py-3"><MedalBadge medal={r.medal} />{!r.verified && <span className="block text-xs text-whistle-ink">Unverified</span>}</td>
                      <td className="px-3 py-3">{r.score ?? '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={results.data.page} pageSize={results.data.pageSize} total={results.data.total} onChange={(p) => set({ page: String(p) })} />
          </>
        )}
      </section>
    </>
  );
}
