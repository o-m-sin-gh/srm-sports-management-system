import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { StatusTrack } from '../components/StatusTrack';
import { Button, ErrorNote, Field, Loading, StatusBadge, inputCls } from '../components/ui';
import { ApiError, api, downloadVia } from '../lib/api';
import { ACTION_LABEL, OPEN_STATUSES, TYPE_LABEL, fmtBytes, fmtDate, fmtDateTime, fmtRange } from '../lib/format';
import type { ApplicationDetail as Detail, DirectorAction } from '../lib/types';

const ACTIONS: { action: DirectorAction; label: string; variant: 'primary' | 'danger' | 'secondary'; prompt: string; needs: 'message' | 'meeting' | null }[] = [
  { action: 'APPROVE', label: 'Approve', variant: 'primary', prompt: 'Remarks for the approval document (optional)', needs: null },
  { action: 'DECLINE', label: 'Decline', variant: 'danger', prompt: 'Reason for declining (optional, the student will see it)', needs: null },
  { action: 'CALL_FOR_MEETING', label: 'Call for a meeting', variant: 'secondary', prompt: 'Note for the student (optional)', needs: 'meeting' },
  { action: 'CUSTOM_RESPONSE', label: 'Send a custom response', variant: 'secondary', prompt: 'Your response to the student', needs: 'message' },
];

function DecisionPanel({ app }: { app: Detail }) {
  const qc = useQueryClient();
  const [pick, setPick] = useState<DirectorAction | null>(null);
  const [message, setMessage] = useState('');
  const [meetingAt, setMeetingAt] = useState('');
  const cfg = ACTIONS.find((a) => a.action === pick);

  const decide = useMutation({
    mutationFn: () =>
      api<Detail>(`/applications/${app.id}/decision`, {
        body: {
          action: pick,
          message: message.trim() || undefined,
          meetingAt: pick === 'CALL_FOR_MEETING' && meetingAt ? new Date(meetingAt).toISOString() : undefined,
        },
      }),
    onSuccess: (data) => {
      qc.setQueryData(['application', app.id], data);
      void qc.invalidateQueries({ queryKey: ['applications'] });
      void qc.invalidateQueries({ queryKey: ['count'] });
      void qc.invalidateQueries({ queryKey: ['recent'] });
      setPick(null); setMessage(''); setMeetingAt('');
    },
  });
  const issues = decide.error instanceof ApiError ? decide.error.issues : [];
  const canSubmit = !!cfg && (cfg.needs !== 'message' || message.trim()) && (cfg.needs !== 'meeting' || meetingAt);

  return (
    <section className="mt-8 rounded-lg border border-line bg-white p-5">
      <h2 className="mb-3 text-xl">Your decision</h2>
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map((a) => (
          <Button key={a.action} variant={pick === a.action ? a.variant : 'secondary'} aria-pressed={pick === a.action} onClick={() => { setPick(a.action); decide.reset(); }}>
            {a.label}
          </Button>
        ))}
      </div>

      {cfg && (
        <div className="mt-5 space-y-4 border-t border-line pt-5">
          {cfg.needs === 'meeting' && (
            <Field label="Meeting date and time" error={issues.find((i) => i.path === 'meetingAt')?.message}>
              <input className={inputCls} type="datetime-local" value={meetingAt} onChange={(e) => setMeetingAt(e.target.value)} />
            </Field>
          )}
          <Field label={cfg.prompt} error={issues.find((i) => i.path === 'message')?.message}>
            <textarea className={inputCls} rows={4} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          {decide.isError && issues.length === 0 ? <ErrorNote error={decide.error} /> : null}
          <div className="flex gap-3">
            <Button variant={cfg.variant === 'secondary' ? 'primary' : cfg.variant} disabled={!canSubmit || decide.isPending} onClick={() => decide.mutate()}>
              {decide.isPending ? 'Saving…' : cfg.label}
            </Button>
            <Button variant="ghost" onClick={() => setPick(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function ApplicationDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['application', id], queryFn: () => api<Detail>(`/applications/${id}`) });

  const withdraw = useMutation({
    mutationFn: () => api(`/applications/${id}/withdraw`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['application', id] });
      void qc.invalidateQueries({ queryKey: ['applications'] });
      void qc.invalidateQueries({ queryKey: ['recent'] });
    },
  });
  const [dlError, setDlError] = useState<unknown>(null);
  const download = (path: string) => { setDlError(null); downloadVia(path).catch(setDlError); };

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <><Link to="/applications" className="text-sm font-semibold text-pitch">Back to applications</Link><div className="mt-4"><ErrorNote error={q.error} /></div></>;

  const a = q.data;
  const role = user!.role;
  const isOpen = OPEN_STATUSES.includes(a.status);

  return (
    <>
      <Link to="/applications" className="text-sm font-semibold text-pitch">Back to applications</Link>

      <div className="mb-8 mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl">{a.subject}</h1>
          <p className="mt-1 text-sm text-muted">{a.referenceNo}, {TYPE_LABEL[a.type]}</p>
        </div>
        <StatusBadge status={a.status} />
      </div>

      <div className="rounded-lg border border-line bg-white px-4 py-6 sm:px-10"><StatusTrack status={a.status} /></div>

      {dlError ? <div className="mt-4"><ErrorNote error={dlError} /></div> : null}

      {a.status === 'APPROVED' && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-pitch-soft px-5 py-4">
          <p className="font-semibold text-pitch">This application is approved.</p>
          <Button onClick={() => download(`/applications/${a.id}/approval-pdf`)}><Download size={16} /> Download approval</Button>
        </div>
      )}

      <section className="mt-8 grid gap-8 md:grid-cols-[1fr_280px]">
        <div>
          <h2 className="mb-2 text-xl">Reason</h2>
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{a.reason}</p>

          <h2 className="mb-2 mt-8 text-xl">Activity</h2>
          <ol className="space-y-4 border-l-2 border-line pl-5">
            <li>
              <p className="font-semibold">Submitted</p>
              <p className="text-sm text-muted">{fmtDateTime(a.submittedAt)}</p>
            </li>
            {a.actions.map((x) => (
              <li key={x.id}>
                <p className="font-semibold">{ACTION_LABEL[x.action]} by the Director</p>
                <p className="text-sm text-muted">{fmtDateTime(x.createdAt)}</p>
                {x.meetingAt && <p className="mt-1 text-sm">Meeting on {fmtDateTime(x.meetingAt)}</p>}
                {x.message && <p className="mt-1 whitespace-pre-wrap text-sm">{x.message}</p>}
              </li>
            ))}
            {a.status === 'WITHDRAWN' && (
              <li><p className="font-semibold">Withdrawn by the student</p>{a.decidedAt && <p className="text-sm text-muted">{fmtDateTime(a.decidedAt)}</p>}</li>
            )}
          </ol>
        </div>

        <aside className="space-y-6 text-sm">
          <div>
            <h2 className="mb-2 text-xl">Details</h2>
            <dl className="space-y-3">
              {role !== 'STUDENT' && (
                <div><dt className="text-muted">Student</dt><dd className="font-semibold">{a.student.user.fullName}</dd><dd className="text-muted">{a.student.registerNo}, {a.student.program}, {a.student.department}, year {a.student.yearOfStudy}</dd></div>
              )}
              <div><dt className="text-muted">Dates</dt><dd className="font-semibold">{fmtRange(a.fromDate, a.toDate)}</dd></div>
              <div><dt className="text-muted">Submitted</dt><dd className="font-semibold">{fmtDate(a.submittedAt)}</dd></div>
            </dl>
          </div>
          <div>
            <h2 className="mb-2 text-xl">Documents</h2>
            {a.documents.length === 0 ? <p className="text-muted">No documents attached.</p> : (
              <ul className="divide-y divide-line rounded-md border border-line bg-white">
                {a.documents.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="min-w-0"><span className="block truncate font-medium">{d.fileName}</span><span className="text-xs text-muted">{fmtBytes(d.sizeBytes)}</span></span>
                    <button className="font-semibold text-pitch" onClick={() => download(`/applications/${a.id}/documents/${d.id}/url`)}>Download</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {role === 'STUDENT' && isOpen && (
            <div>
              <Button variant="secondary" disabled={withdraw.isPending} onClick={() => window.confirm('Withdraw this application? This cannot be undone.') && withdraw.mutate()}>
                {withdraw.isPending ? 'Withdrawing…' : 'Withdraw application'}
              </Button>
              {withdraw.isError && <div className="mt-2"><ErrorNote error={withdraw.error} /></div>}
            </div>
          )}
        </aside>
      </section>

      {role === 'DIRECTOR' && isOpen && <DecisionPanel app={a} />}
    </>
  );
}
