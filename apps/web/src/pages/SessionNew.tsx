import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ErrorNote, Field, Loading, PageHeader, inputCls } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { SESSION_TYPE_LABEL, toLocalInput } from '../lib/format';
import type { SessionType, SportSummary } from '../lib/types';

export default function SessionNew() {
  const { user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [sp] = useSearchParams();
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: SportSummary[] }>('/sports') });

  const [sportId, setSportId] = useState(sp.get('sportId') ?? '');
  const [type, setType] = useState<SessionType>('PRACTICE');
  const [title, setTitle] = useState('');
  const [venue, setVenue] = useState('');
  const [startsAt, setStarts] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(17, 0, 0, 0); return toLocalInput(d); });
  const [endsAt, setEnds] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(19, 0, 0, 0); return toLocalInput(d); });
  const [repeatWeeks, setRepeat] = useState(1);
  const [plan, setPlan] = useState('');

  const create = useMutation({
    mutationFn: () =>
      api<{ items: { id: string }[] }>('/sessions', {
        body: {
          sportId, type, title, venue: venue || undefined,
          startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(),
          plan: plan || undefined, repeatWeeks,
        },
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['sessions'] });
      nav(r.items.length === 1 ? `/sessions/${r.items[0].id}` : `/sports/${sportId}?tab=sessions`);
    },
  });

  if (user!.role !== 'COACH' && user!.role !== 'DIRECTOR') return <Navigate to="/sports" replace />;
  if (sports.isLoading) return <Loading />;

  const options = (sports.data?.items ?? []).filter((s) => s.isActive);
  const issues = create.error instanceof ApiError ? create.error.issues : [];
  const err = (p: string) => issues.find((i) => i.path === p)?.message;
  function submit(e: FormEvent) { e.preventDefault(); create.mutate(); }

  return (
    <>
      <PageHeader title="Schedule a session" />
      <form onSubmit={submit} className="max-w-2xl space-y-5">
        {create.isError && issues.length === 0 ? <ErrorNote error={create.error} /> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Sport" error={err('sportId')}>
            <select className={inputCls} required value={sportId} onChange={(e) => setSportId(e.target.value)}>
              <option value="">Select a sport</option>
              {options.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Session type">
            <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as SessionType)}>
              {Object.entries(SESSION_TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Title" error={err('title')}><input className={inputCls} required minLength={3} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: Batting nets" /></Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Starts" error={err('startsAt')}><input className={inputCls} type="datetime-local" required value={startsAt} onChange={(e) => setStarts(e.target.value)} /></Field>
          <Field label="Ends" error={err('endsAt')}><input className={inputCls} type="datetime-local" required min={startsAt} value={endsAt} onChange={(e) => setEnds(e.target.value)} /></Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Venue"><input className={inputCls} maxLength={120} value={venue} onChange={(e) => setVenue(e.target.value)} /></Field>
          <Field label="Repeat weekly for" hint={repeatWeeks > 1 ? `Creates ${repeatWeeks} sessions, one each week at the same time.` : 'One session only.'}>
            <select className={inputCls} value={repeatWeeks} onChange={(e) => setRepeat(Number(e.target.value))}>
              <option value={1}>This session only</option>
              {[2, 4, 8, 12, 16, 26].map((n) => <option key={n} value={n}>{n} weeks</option>)}
            </select>
          </Field>
        </div>
        <Field label="Plan (optional)" hint="Drills and focus areas. Athletes can read this."><textarea className={inputCls} rows={4} maxLength={4000} value={plan} onChange={(e) => setPlan(e.target.value)} /></Field>
        <div className="flex gap-3">
          <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Scheduling…' : 'Schedule session'}</Button>
          <Button type="button" variant="secondary" onClick={() => nav(-1)}>Cancel</Button>
        </div>
      </form>
    </>
  );
}
