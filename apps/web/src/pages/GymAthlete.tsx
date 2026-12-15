import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { PlanCard, SessionList } from '../components/GymLists';
import { ProgressPanel } from '../components/ProgressPanel';
import { Button, Empty, ErrorNote, Field, Loading, Tabs, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { toLocalInput } from '../lib/format';
import type { GymAthleteDetail } from '../lib/types';

type Tab = 'progress' | 'plans' | 'sessions';

function ScheduleForm({ a }: { a: GymAthleteDetail }) {
  const qc = useQueryClient();
  const [at, setAt] = useState(() => { const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0); return toLocalInput(d); });
  const [planId, setPlanId] = useState(a.plans.find((p) => p.active)?.id ?? '');
  const [notes, setNotes] = useState('');
  const create = useMutation({
    mutationFn: () => api('/gym/sessions', { body: { studentId: a.athlete.id, planId: planId || null, scheduledAt: new Date(at).toISOString(), notes: notes || undefined } }),
    onSuccess: () => { setNotes(''); void qc.invalidateQueries({ queryKey: ['gym'] }); },
  });
  function submit(e: FormEvent) { e.preventDefault(); create.mutate(); }
  return (
    <form onSubmit={submit} className="mb-6 grid gap-4 rounded-lg border border-line bg-white p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="Date and time"><input className={inputCls} type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} /></Field>
      <Field label="Plan">
        <select className={inputCls} value={planId} onChange={(e) => setPlanId(e.target.value)}>
          <option value="">No plan</option>
          {a.plans.map((p) => <option key={p.id} value={p.id}>{p.title}{p.active ? '' : ' (not active)'}</option>)}
        </select>
      </Field>
      <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Scheduling…' : 'Schedule session'}</Button>
      <div className="sm:col-span-3"><Field label="Notes (optional)"><input className={inputCls} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field></div>
      {create.isError && <div className="sm:col-span-3"><ErrorNote error={create.error} /></div>}
    </form>
  );
}

export default function GymAthlete() {
  const { id = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const q = useQuery({ queryKey: ['gym', 'athlete', id], queryFn: () => api<GymAthleteDetail>(`/gym/athletes/${id}`) });
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <><Link to="/gym" className="text-sm font-semibold text-pitch">Back to athletes</Link><div className="mt-4"><ErrorNote error={q.error} /></div></>;
  const a = q.data;
  const raw = sp.get('tab') as Tab | null;
  const tab: Tab = raw === 'plans' || raw === 'sessions' ? raw : 'progress';

  return (
    <>
      <Link to="/gym" className="text-sm font-semibold text-pitch">Back to athletes</Link>
      <div className="mb-6 mt-3">
        <h1 className="text-3xl">{a.athlete.name}</h1>
        <p className="mt-1 text-sm text-muted">{[a.athlete.registerNo, `${a.athlete.program} ${a.athlete.department}`, `year ${a.athlete.yearOfStudy}`, a.athlete.sports.join(', ')].filter(Boolean).join(', ')}</p>
      </div>
      <Tabs value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} tabs={[{ id: 'progress', label: 'Progress' }, { id: 'plans', label: `Plans (${a.plans.length})` }, { id: 'sessions', label: 'Sessions' }]} />

      {tab === 'progress' && <ProgressPanel progress={a.progress} />}

      {tab === 'plans' && (
        <>
          {a.canEdit && <div className="mb-4"><Link to={`/gym/plans/new?studentId=${a.athlete.id}`}><Button>New plan</Button></Link></div>}
          {a.plans.length === 0 ? <Empty title="No plans yet">{a.canEdit ? 'Create a workout plan for this athlete.' : undefined}</Empty> : (
            <div className="space-y-5">{a.plans.map((p) => <PlanCard key={p.id} plan={p} editHref={a.canEdit ? `/gym/plans/${p.id}/edit` : undefined} />)}</div>
          )}
        </>
      )}

      {tab === 'sessions' && (
        <>
          {a.canEdit && <ScheduleForm a={a} />}
          <h2 className="mb-3 text-xl">Upcoming</h2>
          <div className="mb-8"><SessionList items={a.upcoming} empty="Nothing is scheduled." /></div>
          <h2 className="mb-3 text-xl">Recent</h2>
          <SessionList items={a.recent} empty="No sessions yet." />
        </>
      )}
    </>
  );
}
