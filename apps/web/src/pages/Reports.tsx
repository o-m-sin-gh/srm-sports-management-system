import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ErrorNote, Field, PageHeader, Tabs, inputCls } from '../components/ui';
import { api, downloadFile } from '../lib/api';
import { LEVEL_LABEL, STATUS_LABEL, TYPE_LABEL } from '../lib/format';
import type { Role, SportSummary } from '../lib/types';

type ReportId = 'attendance' | 'training' | 'gym' | 'competitions' | 'applications';
type Fmt = 'xlsx' | 'pdf' | 'csv';
const REPORTS: { id: ReportId; label: string; about: string; roles: Role[] }[] = [
  { id: 'attendance', label: 'Attendance', about: 'One row per enrolled athlete and sport for an academic year, with present, late, absent and excused counts and the attendance percentage.', roles: ['DIRECTOR', 'ADMIN', 'HOD', 'COACH'] },
  { id: 'training', label: 'Training sessions', about: 'One row per session in a period, with who coached it, how many athletes were present, late, absent or excused, and whether attendance was recorded.', roles: ['DIRECTOR', 'ADMIN', 'HOD', 'COACH'] },
  { id: 'gym', label: 'Gym activity', about: 'One row per athlete with gym sessions completed, missed and upcoming in a period, plus total sets and training volume.', roles: ['DIRECTOR', 'HOD', 'COACH', 'GYM_TRAINER'] },
  { id: 'competitions', label: 'Competition results', about: 'Results with a medal summary. A team medal counts once. Verified results only, unless you include the rest.', roles: ['DIRECTOR', 'ADMIN', 'HOD'] },
  { id: 'applications', label: 'Applications', about: 'Every application with its type, dates and decision status. Includes medical leave, so it is available to the Director only.', roles: ['DIRECTOR'] },
];
const FORMATS: { id: Fmt; label: string }[] = [{ id: 'xlsx', label: 'Excel' }, { id: 'pdf', label: 'PDF' }, { id: 'csv', label: 'CSV' }];

export default function Reports() {
  const { user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const available = REPORTS.filter((r) => r.roles.includes(user!.role));
  const requested = sp.get('report') as ReportId | null;
  const report = available.find((r) => r.id === requested) ?? available[0];

  const [v, setV] = useState<Record<string, string>>({ below: sp.get('below') ?? '' });
  const [fmt, setFmt] = useState<Fmt>('xlsx');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));

  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: SportSummary[] }>('/sports') });
  const years = useQuery({ queryKey: ['academic-years'], queryFn: () => api<{ items: { id: string; label: string; isCurrent: boolean }[] }>('/academic-years') });

  if (!report) return <Navigate to="/" replace />;

  const pick = (key: string, label: string, children: React.ReactNode) => (
    <Field label={label}><select className={inputCls} value={v[key] ?? ''} onChange={(e) => set(key, e.target.value)}>{children}</select></Field>
  );
  const date = (key: string, label: string) => <Field label={label}><input className={inputCls} type="date" value={v[key] ?? ''} onChange={(e) => set(key, e.target.value)} /></Field>;
  const sportSelect = pick('sportId', 'Sport', <><option value="">All sports</option>{sports.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</>);
  const yearSelect = pick('academicYearId', 'Academic year', <><option value="">{report.id === 'attendance' ? 'Current year' : 'All years'}</option>{years.data?.items.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</>);

  async function download() {
    setBusy(true); setError(null);
    try {
      const { includeUnverified, ...rest } = v;
      const query = { ...rest, format: fmt, ...(report.id === 'competitions' ? { verifiedOnly: includeUnverified === '1' ? 'false' : 'true' } : {}) };
      await downloadFile(`/reports/${report.id}`, query, `${report.id}-report-${new Date().toISOString().slice(0, 10)}.${fmt}`);
    } catch (e) { setError(e); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Reports" />
      <Tabs value={report.id} onChange={(id) => { setSp({ report: id }, { replace: true }); setV({}); setError(null); }} tabs={available.map((r) => ({ id: r.id, label: r.label }))} />
      <p className="mb-6 max-w-2xl text-sm text-muted">{report.about}</p>

      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        {report.id === 'attendance' && <>{yearSelect}{sportSelect}<Field label="Only athletes below (%)" hint="Leave empty for everyone"><input className={inputCls} type="number" min={1} max={100} value={v.below ?? ''} onChange={(e) => set('below', e.target.value)} placeholder="75" /></Field></>}
        {report.id === 'training' && <>{sportSelect}<div />{date('from', 'From')}{date('to', 'Until')}<p className="text-xs text-muted sm:col-span-2">Without dates, the last 30 days are included.</p></>}
        {report.id === 'gym' && <>{date('from', 'From')}{date('to', 'Until')}<p className="text-xs text-muted sm:col-span-2">Without dates, the last 30 days are included.</p></>}
        {report.id === 'competitions' && <>
          {yearSelect}{sportSelect}
          {pick('level', 'Level', <><option value="">All levels</option>{Object.entries(LEVEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</>)}
          <div />{date('from', 'Competitions from')}{date('to', 'Competitions until')}
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="h-4 w-4 accent-[#0054A6]" checked={v.includeUnverified === '1'} onChange={(e) => set('includeUnverified', e.target.checked ? '1' : '')} />Include unverified results</label>
        </>}
        {report.id === 'applications' && <>
          {pick('status', 'Status', <><option value="">All statuses</option>{Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</>)}
          {pick('type', 'Type', <><option value="">All types</option>{Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</>)}
          {date('from', 'Submitted from')}{date('to', 'Submitted until')}
        </>}
      </div>

      <fieldset className="mt-6">
        <legend className="mb-2 text-sm font-semibold">Format</legend>
        <div className="inline-flex overflow-hidden rounded-md border border-line bg-white text-sm font-semibold">
          {FORMATS.map((f) => (
            <label key={f.id} className="cursor-pointer border-l border-line first:border-l-0">
              <input type="radio" name="fmt" className="peer sr-only" checked={fmt === f.id} onChange={() => setFmt(f.id)} />
              <span className="block px-5 py-2 text-muted peer-checked:bg-pitch peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-pitch">{f.label}</span>
            </label>
          ))}
        </div>
        {fmt === 'pdf' && <p className="mt-2 max-w-xl text-xs text-muted">PDFs use a standard font, so names in non-Latin scripts may not display. Excel and CSV keep every character.</p>}
      </fieldset>

      <div className="mt-6"><Button disabled={busy} onClick={() => void download()}>{busy ? 'Preparing…' : 'Download report'}</Button></div>
      {error ? <div className="mt-4 max-w-xl"><ErrorNote error={error} /></div> : null}
      <p className="mt-6 max-w-xl text-xs text-muted">Reports contain personal data. Every download is recorded in the audit log.</p>
    </>
  );
}
