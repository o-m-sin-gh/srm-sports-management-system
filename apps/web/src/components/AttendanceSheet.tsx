import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { ATTENDANCE_LABEL, fmtDateTime } from '../lib/format';
import type { AttendancePayload, AttendanceStatus } from '../lib/types';
import { AttendanceBadge, Button, Empty, ErrorNote, Loading, cx, inputCls } from './ui';

const ORDER: AttendanceStatus[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
const ON: Record<AttendanceStatus, string> = {
  PRESENT: 'peer-checked:bg-pitch peer-checked:text-white',
  LATE: 'peer-checked:bg-whistle peer-checked:text-ink',
  ABSENT: 'peer-checked:bg-brick peer-checked:text-white',
  EXCUSED: 'peer-checked:bg-tide peer-checked:text-white',
};
type Draft = Record<string, { status: AttendanceStatus | null; remarks: string }>;

export function AttendanceSheet({ sessionId }: { sessionId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['attendance', sessionId], queryFn: () => api<AttendancePayload>(`/sessions/${sessionId}/attendance`) });
  const [draft, setDraft] = useState<Draft>({});
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const dirtyRef = useRef(false);

  const mark = (v: boolean) => { dirtyRef.current = v; setDirty(v); };

  // Load server state into the draft, but never overwrite edits the coach hasn't saved
  useEffect(() => {
    if (q.data && !dirtyRef.current) {
      setDraft(Object.fromEntries(q.data.roster.map((r) => [r.studentId, { status: r.status, remarks: r.remarks ?? '' }])));
    }
  }, [q.data]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useMutation({
    mutationFn: () =>
      api<AttendancePayload>(`/sessions/${sessionId}/attendance`, {
        method: 'PUT',
        body: {
          records: Object.entries(draft)
            .filter(([, v]) => v.status)
            .map(([studentId, v]) => ({ studentId, status: v.status, remarks: v.remarks.trim() || undefined })),
        },
      }),
    onSuccess: (data) => {
      mark(false);
      setSavedAt(new Date());
      qc.setQueryData(['attendance', sessionId], data);
      setDraft(Object.fromEntries(data.roster.map((r) => [r.studentId, { status: r.status, remarks: r.remarks ?? '' }])));
      void qc.invalidateQueries({ queryKey: ['sessions'] });
      void qc.invalidateQueries({ queryKey: ['session', sessionId] });
      void qc.invalidateQueries({ queryKey: ['sport-roster'] });
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorNote error={q.error} />;

  const { roster, canEdit, markingOpensAt } = q.data;
  if (roster.length === 0) {
    return <Empty title="No athletes are enrolled for this session">Enroll athletes from the sport’s Athletes tab, then return here.</Empty>;
  }

  const notYetOpen = new Date() < new Date(markingOpensAt);
  const locked = !canEdit || notYetOpen;
  const set = (id: string, patch: Partial<Draft[string]>) => {
    setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
    mark(true);
    setSavedAt(null);
  };

  const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0, none: 0 };
  for (const r of roster) { const s = draft[r.studentId]?.status; if (s) counts[s]++; else counts.none++; }
  const hasHints = roster.some((r) => r.leaveHint && !draft[r.studentId]?.status);

  return (
    <div>
      {canEdit && notYetOpen && (
        <p className="mb-4 rounded-md bg-whistle-soft px-4 py-3 text-sm text-whistle-ink">Attendance opens at {fmtDateTime(markingOpensAt)}.</p>
      )}
      {!canEdit && <p className="mb-4 rounded-md bg-[#ECEFEA] px-4 py-3 text-sm">You can view attendance for this session but not change it.</p>}

      {!locked && (
        <div className="mb-3 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => roster.forEach((r) => !draft[r.studentId]?.status && set(r.studentId, { status: 'PRESENT' }))}>
            Mark remaining as present
          </Button>
          {hasHints && (
            <Button variant="secondary" onClick={() => roster.forEach((r) => r.leaveHint && !draft[r.studentId]?.status && set(r.studentId, { status: 'EXCUSED' }))}>
              Excuse athletes on approved leave
            </Button>
          )}
        </div>
      )}

      <ul className="divide-y divide-line rounded-lg border border-line bg-white">
        {roster.map((r) => {
          const d = draft[r.studentId] ?? { status: null, remarks: '' };
          return (
            <li key={r.studentId} className="grid gap-3 px-4 py-3 md:grid-cols-[1fr_auto] md:items-center">
              <div className="min-w-0">
                <p className="font-semibold">{r.fullName}</p>
                <p className="text-xs text-muted">
                  {r.registerNo}
                  {r.inactive && ', no longer enrolled'}
                  {r.leaveHint && !d.status && <span className="ml-2 rounded bg-tide-soft px-1.5 py-0.5 font-semibold text-tide">{r.leaveHint === 'ON_DUTY' ? 'Approved on-duty today' : 'Approved leave today'}</span>}
                </p>
              </div>
              {locked ? (
                <AttendanceBadge status={d.status} />
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <div role="radiogroup" aria-label={`Attendance for ${r.fullName}`} className="inline-flex overflow-hidden rounded-md border border-line">
                    {ORDER.map((s) => (
                      <label key={s} className="cursor-pointer border-l border-line first:border-l-0">
                        <input type="radio" className="peer sr-only" name={`att-${r.studentId}`} checked={d.status === s} onChange={() => set(r.studentId, { status: s })} />
                        <span className={cx('block px-3 py-1.5 text-sm font-semibold text-muted peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-pitch', ON[s])}>
                          {ATTENDANCE_LABEL[s]}
                        </span>
                      </label>
                    ))}
                  </div>
                  <input
                    className={cx(inputCls, 'w-44 py-1.5')}
                    aria-label={`Note for ${r.fullName}`}
                    placeholder="Note"
                    maxLength={200}
                    value={d.remarks}
                    onChange={(e) => set(r.studentId, { remarks: e.target.value })}
                  />
                </div>
              )}
              {locked && d.remarks && <p className="text-sm text-muted md:col-span-2">{d.remarks}</p>}
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-0 -mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-chalk/95 px-4 py-3 backdrop-blur md:mx-0 md:rounded-b-lg">
        <p className="text-sm" aria-live="polite">
          <span className="font-semibold">{counts.PRESENT}</span> present, <span className="font-semibold">{counts.LATE}</span> late,{' '}
          <span className="font-semibold">{counts.ABSENT}</span> absent, <span className="font-semibold">{counts.EXCUSED}</span> excused
          {counts.none > 0 && <>, <span className="font-semibold">{counts.none}</span> not marked</>}
          {savedAt && !dirty && <span className="ml-3 font-semibold text-pitch">Attendance saved</span>}
        </p>
        {!locked && (
          <Button disabled={!dirty || save.isPending || counts.PRESENT + counts.LATE + counts.ABSENT + counts.EXCUSED === 0} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save attendance'}
          </Button>
        )}
      </div>
      {save.isError && <div className="mt-3"><ErrorNote error={save.error} /></div>}
    </div>
  );
}
