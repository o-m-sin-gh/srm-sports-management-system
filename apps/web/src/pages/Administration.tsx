import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, ApiError, downloadFile } from '../lib/api';
import { fmtDate, fmtDateTime, STATUS_LABEL } from '../lib/format';
import type { ApplicationStatus, Role, Paged } from '../lib/types';
import { Button, ErrorNote, Field, Loading, PageHeader, inputCls } from '../components/ui';
import { Pagination } from '../components/Pagination';
import Directory from './Directory';
import ImportUsers from './ImportUsers';
import './administration.css';

type Actor = { fullName: string };
type Log = {
  id: string;
  actorId: string | null;
  actor: Actor | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: unknown;
  createdAt: string;
};
export type Batch = {
  id: string;
  actor: Actor;
  fileName: string;
  kind: string;
  createdAt: string;
  created: number;
  updated: number;
  rejected: number;
};
type Year = { id: string; label: string; startDate: string; endDate: string; isCurrent: boolean };
export type Summary = {
  years: Year[];
  departments: { name: string; active: boolean }[];
  sports: { id: string; name: string }[];
  counts: { role: Role; status: string; _count: number }[];
  athletes: number;
  batches: Batch[];
  recent: Log[];
};
export type Credential = { email: string; password: string };
export function useWork() {
  const qc = useQueryClient();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function run(fn: () => Promise<unknown>, message = '') {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      await fn();
      setNotice(message);
      if (message) await qc.invalidateQueries();
    } catch (e) {
      setError(
        e instanceof ApiError && e.issues.length
          ? new Error(e.issues.map((i) => i.path + ' ' + i.message).join(' · '))
          : e,
      );
    } finally {
      setBusy(false);
    }
  }
  return {
    run,
    busy,
    feedback: (
      <div aria-live="polite">
        {!!error && <ErrorNote error={error} />}
        {notice && (
          <p className="my-3 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{notice}</p>
        )}
        {busy && <p className="my-2 text-sm">Working…</p>}
      </div>
    ),
  };
}

export function saveCsv(name: string, rows: string[][]) {
  const csv = rows
    .map((row) =>
      row.map((s) => '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"').join(','),
    )
    .join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Credentials({ items, close }: { items: Credential[]; close: () => void }) {
  const [show, setShow] = useState(false);
  return (
    <section className="admin-box border-amber-300">
      <h2>Temporary passwords · {items.length}</h2>
      <p>
        Available here only once. Each password expires in 72 hours. Deliver each credential privately to its
        owner and securely delete any downloaded copy.
      </p>
      <div className="actions">
        <Button variant="secondary" onClick={() => setShow(!show)}>
          {show ? 'Hide' : 'Reveal'} passwords
        </Button>
        <Button
          onClick={() =>
            saveCsv('Private-handover.csv', [
              ['Email', 'Temporary password'],
              ...items.map((i) => [i.email, i.password]),
            ])
          }
        >
          Download private CSV
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            if (window.confirm('Close and discard these passwords? You can issue new ones later.')) close();
          }}
        >
          Done
        </Button>
      </div>
      {show && (
        <div className="max-h-64 overflow-auto">
          {items.map((c) => (
            <p key={c.email}>
              {c.email} · <code className="select-all">{c.password}</code>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

export function Grid({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
const useSummary = () =>
  useQuery({ queryKey: ['admin', 'summary'], queryFn: () => api<Summary>('/admin/summary') });
const links = [
  ['summary', 'Administration summary'],
  ['users', 'Users'],
  ['import', 'Bulk import'],
  ['history', 'Import history'],
  ['setup', 'Departments & years'],
  ['od', 'OD status'],
  ['audit', 'Audit log'],
] as const;
export function AdminSummary({ home = false }: { home?: boolean }) {
  const { user } = useAuth();
  const director = user?.role === 'DIRECTOR';
  const { data, error } = useSummary();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  const count = (role?: Role, status?: string) =>
    data.counts
      .filter((c) => (!role || c.role === role) && (!status || c.status === status))
      .reduce((n, c) => n + c._count, 0);
  return (
    <div className="administration">
      {!(home && director) && <>
      <div className="admin-stats">
        {Object.entries({
          Students: count('STUDENT'),
          Staff: count() - count('STUDENT'),
          'Active athletes': data.athletes,
          'Active coaches': count('COACH', 'ACTIVE'),
          Sports: data.sports.length,
          Inactive: count() - count(undefined, 'ACTIVE'),
        }).slice(0, home ? 4 : 6).map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {!home && <div className="actions">
        {[
          ['Add student', '/admin/users?new=STUDENT'],
          ['Add staff', '/admin/users?new=COACH'],
          ['Assign sport', '/sports'],
          ['Export records', '/admin/users'],
        ].map(([name, to]) => (
          <Link to={to} key={to}>
            {name} →
          </Link>
        ))}
      </div>}
      </>}
      <div className={home && director ? "" : "grid gap-4 lg:grid-cols-2"}>
        {!(home && director) && <section className="admin-box">
          <h2>Recent imports</h2>
          {!data.batches.length && <p>No imports yet.</p>}
          {data.batches.map((b) => (
            <p key={b.id}>
              {b.fileName} · {b.created} new · {b.updated} updated · {b.rejected} skipped
            </p>
          ))}
          <Link to="/admin/history">View history →</Link>
        </section>}
        <section className="admin-box">
          <h2>{director ? 'Administrative activity' : 'My recent activity'}</h2>
          {!data.recent.length && <p>No recent account changes.</p>}
          {data.recent.slice(0, home ? 3 : 5).map((l) => (
            <p key={l.id}>
              {l.actor?.fullName} · {l.action.replace(/[._]/g, ' ')} · {fmtDateTime(l.createdAt)}
            </p>
          ))}
        </section>
      </div>
    </div>
  );
}
function Setup({ data }: { data: Summary }) {
  const { run, busy, feedback } = useWork();
  const [name, setName] = useState('');
  const department = (name: string, active: boolean) =>
    run(async () => {
      await api('/admin/departments', { body: { name, active } });
      setName('');
    }, 'Department saved.');
  const year = (body: Partial<Year>) => run(() => api('/admin/years', { body }), 'Academic year saved.');
  return (
    <>
      {feedback}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="admin-box">
          <h2>Departments</h2>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void department(name, true);
            }}
          >
            <input
              className={inputCls}
              aria-label="Department name"
              placeholder="Department name"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button disabled={busy}>Add</Button>
          </form>
          {data.departments.map((d) => (
            <div key={d.name} className="flex items-center justify-between border-b py-2">
              {d.name}
              <Button variant="ghost" disabled={busy} onClick={() => void department(d.name, !d.active)}>
                {d.active ? 'Archive' : 'Restore'}
              </Button>
            </div>
          ))}
        </section>
        <section className="admin-box">
          <h2>Academic years</h2>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void year({
                label: String(f.get('label')),
                startDate: String(f.get('start')),
                endDate: String(f.get('end')),
                isCurrent: false,
              });
            }}
          >
            <Field label="Year label">
              <input name="label" required placeholder="2027-28" className={inputCls} />
            </Field>
            <Field label="Starts">
              <input type="date" name="start" required className={inputCls} />
            </Field>
            <Field label="Ends">
              <input type="date" name="end" required className={inputCls} />
            </Field>
            <Button disabled={busy}>Add academic year</Button>
          </form>
          {data.years.map((y) => (
            <div className="flex flex-wrap items-center justify-between border-b py-2" key={y.id}>
              <span>
                {y.label}
                <small className="block">
                  {fmtDate(y.startDate)} – {fmtDate(y.endDate)}
                </small>
              </span>
              {y.isCurrent ? (
                <b>Current</b>
              ) : (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Switch to ' + y.label + '? Enrollments stay in their original year.'))
                      void year({ ...y, isCurrent: true });
                  }}
                >
                  Make current
                </Button>
              )}
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
type OD = {
  id: string;
  referenceNo: string;
  fromDate: string;
  toDate: string;
  status: ApplicationStatus;
  student: { registerNo: string; user: Actor };
};
function Records({ section }: { section: string }) {
  const [page, setPage] = useState(1);
  const [sp] = useSearchParams();
  const actorId = sp.get('actorId') ?? undefined;
  const [q, setQ] = useState('');
  const { run, feedback } = useWork();
  const path = section === 'history' ? 'imports' : section;
  const { data, error } = useQuery({
    queryKey: ['admin', path, page, q, actorId],
    queryFn: () => api<Paged<Log | Batch | OD>>('/admin/' + path, { query: { page, q, actorId } }),
  });
  return (
    <section className="admin-box">
      {section === 'audit' && (
        <>
          <input
            className={inputCls}
            aria-label="Search audit actions"
            value={q}
            placeholder="Filter by action"
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
          {actorId && <Link to="/admin/audit">Show all actors</Link>}
        </>
      )}
      {feedback}
      {error ? (
        <ErrorNote error={error} />
      ) : !data ? (
        <Loading />
      ) : !data.items.length ? (
        <p>No records found.</p>
      ) : (
        <>
          <Grid
            head={
              section === 'history'
                ? ['Imported', 'File', 'By', 'Created', 'Updated', 'Skipped', 'Report']
                : section === 'od'
                  ? ['Reference', 'Student', 'Dates', 'Status']
                  : ['Time', 'Actor', 'Action', 'Details']
            }
          >
            {data.items.map((r) =>
              'fileName' in r ? (
                <tr key={r.id}>
                  <td>{fmtDateTime(r.createdAt)}</td>
                  <td>{r.fileName}</td>
                  <td>{r.actor.fullName}</td>
                  <td>{r.created}</td>
                  <td>{r.updated}</td>
                  <td>{r.rejected}</td>
                  <td>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void run(() =>
                          downloadFile('/admin/imports/' + r.id + '/report', {}, 'Import-' + r.id + '.xlsx'),
                        )
                      }
                    >
                      Download
                    </Button>
                  </td>
                </tr>
              ) : 'referenceNo' in r ? (
                <tr key={r.id}>
                  <td>{r.referenceNo}</td>
                  <td>
                    {r.student.user.fullName} · {r.student.registerNo}
                  </td>
                  <td>
                    {fmtDate(r.fromDate)} – {fmtDate(r.toDate)}
                  </td>
                  <td>{STATUS_LABEL[r.status]}</td>
                </tr>
              ) : (
                <tr key={r.id}>
                  <td>{fmtDateTime(r.createdAt)}</td>
                  <td>{r.actor?.fullName ?? 'System'}</td>
                  <td>{r.action}</td>
                  <td>
                    {r.entityType} {r.entityId}
                    <small className="block">{JSON.stringify(r.metadata)}</small>
                  </td>
                </tr>
              ),
            )}
          </Grid>
          <Pagination {...data} onChange={setPage} />
        </>
      )}
    </section>
  );
}
function Workspace({ section }: { section: string }) {
  const { data, error } = useSummary();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  if (section === 'setup') return <Setup data={data} />;
  if (section === 'users') return <Directory data={data} />;
  if (section === 'import') return <ImportUsers data={data} />;
  return <Records key={section} section={section} />;
}
export default function Administration() {
  const { user } = useAuth();
  const { section = '' } = useParams();
  const director = user?.role === 'DIRECTOR';
  const item = links.find(([key]) => key === section);
  if (!item || (!director && (user?.role !== 'ADMIN' || section === 'audit')))
    return <Navigate to="/" replace />;
  return (
    <div className="administration">
      <PageHeader title={item[1]} />
      {section === "summary" ? <AdminSummary/> : <Workspace section={section} />}
    </div>
  );
}
