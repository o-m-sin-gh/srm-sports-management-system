import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Pagination } from '../components/Pagination';
import { Button, Empty, ErrorNote, Loading, PageHeader, StatusBadge, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { STATUS_LABEL, TYPE_LABEL, fmtDate, fmtRange } from '../lib/format';
import type { ApplicationSummary, Paged } from '../lib/types';

function StatusTotals() {
  const [open, setOpen] = useState(false);
  const statuses = ['SUBMITTED', 'UNDER_REVIEW', 'MEETING_REQUESTED', 'APPROVED'] as const;
  const totals = useQuery({
    queryKey: ['applications', 'status-totals'],
    enabled: open,
    queryFn: () => Promise.all(statuses.map(async status => {
      const { total } = await api<Paged<ApplicationSummary>>('/applications', { query: { status, pageSize: 1 } });
      return { status, total };
    })),
  });
  return <details className="mb-4" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold text-pitch">All application totals</summary>
    {totals.isLoading ? <Loading /> : totals.error ? <ErrorNote error={totals.error}/> :
      <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {totals.data?.map(({status, total}) => <Link key={status} to={'/applications?status=' + status}
          className="rounded-lg border border-line bg-white p-3 hover:bg-pitch-soft">
          {STATUS_LABEL[status]} <strong>{total}</strong>
        </Link>)}
      </div>}
  </details>;
}

export default function ApplicationsList() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? '';
  const type = sp.get('type') ?? '';
  const q = sp.get('q') ?? '';
  const page = Number(sp.get('page') ?? 1);
  const isStudent = user!.role === 'STUDENT';

  // Debounce free-text search so we don't query on every keystroke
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

  const query = useQuery({
    queryKey: ['applications', { status, type, q, page }],
    queryFn: () => api<Paged<ApplicationSummary>>('/applications', { query: { status, type, q, page, pageSize: 15 } }),
    placeholderData: (prev) => prev,
  });
  const filtered = !!(status || type || q);

  return (
    <>
      <PageHeader title={isStudent ? 'My applications' : 'Applications'}>
        {isStudent && <Link to="/applications/new"><Button>New application</Button></Link>}
      </PageHeader>
      {user?.role === 'DIRECTOR' && <StatusTotals />}

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_180px_180px]">
        <input className={inputCls} type="search" placeholder={isStudent ? 'Search by reference or subject' : 'Search by student, register number or reference'} aria-label="Search applications" value={text} onChange={(e) => setText(e.target.value)} />
        <select className={inputCls} aria-label="Filter by status" value={status} onChange={(e) => set({ status: e.target.value, page: '' })}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className={inputCls} aria-label="Filter by type" value={type} onChange={(e) => set({ type: e.target.value, page: '' })}>
          <option value="">All types</option>
          {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      {query.isLoading ? <Loading /> : query.isError ? <ErrorNote error={query.error} /> : !query.data?.items.length ? (
        filtered ? <Empty title="No applications match these filters">Clear a filter or change the search.</Empty>
        : isStudent ? <Empty title="You haven’t submitted any applications"><Link className="font-semibold text-pitch underline" to="/applications/new">Submit your first application</Link></Empty>
        : <Empty title="No applications yet" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line bg-chalk text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Reference</th>
                  {!isStudent && <th className="px-4 py-3 font-semibold">Student</th>}
                  <th className="px-4 py-3 font-semibold">Subject</th>
                  <th className="px-4 py-3 font-semibold">Dates</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {query.data.items.map((a) => (
                  <tr key={a.id} onClick={() => nav(`/applications/${a.id}`)} className="cursor-pointer hover:bg-pitch-soft">
                    <td className="px-4 py-3 font-semibold"><Link to={`/applications/${a.id}`} className="text-pitch underline-offset-2 hover:underline">{a.referenceNo}</Link></td>
                    {!isStudent && <td className="px-4 py-3">{a.student.user.fullName}<span className="block text-xs text-muted">{a.student.registerNo}</span></td>}
                    <td className="px-4 py-3">{a.subject}<span className="block text-xs text-muted">{TYPE_LABEL[a.type]}</span></td>
                    <td className="px-4 py-3 text-muted">{fmtRange(a.fromDate, a.toDate)}</td>
                    <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                    <td className="px-4 py-3 text-muted">{fmtDate(a.submittedAt)}</td>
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
