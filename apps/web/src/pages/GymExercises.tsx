import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Empty, ErrorNote, Field, Loading, PageHeader, cx, inputCls } from '../components/ui';
import { ApiError, api } from '../lib/api';
import type { LibraryExercise } from '../lib/types';

const METRICS = [['tracksWeight', 'Weight'], ['tracksReps', 'Reps'], ['tracksDuration', 'Duration'], ['tracksDistance', 'Distance']] as const;
type Draft = { name: string; muscleGroup: string; equipment: string; tracksWeight: boolean; tracksReps: boolean; tracksDuration: boolean; tracksDistance: boolean };
const empty: Draft = { name: '', muscleGroup: '', equipment: '', tracksWeight: true, tracksReps: true, tracksDuration: false, tracksDistance: false };
const measures = (e: Pick<Draft, 'tracksWeight' | 'tracksReps' | 'tracksDuration' | 'tracksDistance'>) => METRICS.filter(([k]) => e[k]).map(([, l]) => l).join(', ');

function ExerciseForm({ initial, locked, submitLabel, onSubmit, onCancel, pending, error }: {
  initial: Draft; locked?: boolean; submitLabel: string; onSubmit: (d: Draft) => void; onCancel?: () => void; pending: boolean; error: unknown;
}) {
  const [d, setD] = useState(initial);
  const issues = error instanceof ApiError ? error.issues : [];
  function submit(e: FormEvent) { e.preventDefault(); onSubmit(d); }
  return (
    <form onSubmit={submit} className="grid gap-4 rounded-lg border border-line bg-white p-5 sm:grid-cols-3">
      <Field label="Name" error={issues.find((i) => i.path === 'name')?.message}><input className={inputCls} required minLength={2} maxLength={80} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
      <Field label="Muscle group"><input className={inputCls} maxLength={40} value={d.muscleGroup} onChange={(e) => setD({ ...d, muscleGroup: e.target.value })} placeholder="Legs, Chest, Core…" /></Field>
      <Field label="Equipment"><input className={inputCls} maxLength={60} value={d.equipment} onChange={(e) => setD({ ...d, equipment: e.target.value })} /></Field>
      <fieldset className="sm:col-span-3">
        <legend className="mb-1 text-sm font-semibold">What is recorded for each set</legend>
        <div className="flex flex-wrap gap-5">
          {METRICS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#0054A6]" disabled={locked} checked={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.checked })} />{l}</label>)}
        </div>
        {locked && <p className="mt-1 text-xs text-muted">Sets have been logged, so the measurements can’t change. Archive this exercise and create a new one if needed.</p>}
        {issues.find((i) => i.path.startsWith('tracks')) && <p role="alert" className="mt-1 text-xs font-medium text-brick">Track at least one measurement.</p>}
      </fieldset>
      {error && issues.length === 0 ? <div className="sm:col-span-3"><ErrorNote error={error} /></div> : null}
      <div className="flex gap-2 sm:col-span-3"><Button type="submit" disabled={pending}>{pending ? 'Saving…' : submitLabel}</Button>{onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}</div>
    </form>
  );
}

export default function GymExercises() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['gym', 'exercises', { q, archived }], queryFn: () => api<{ items: LibraryExercise[] }>('/gym/exercises', { query: { q, includeArchived: archived ? 'true' : 'false' } }) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['gym', 'exercises'] });
  const create = useMutation({ mutationFn: (d: Draft) => api('/gym/exercises', { body: { ...d, muscleGroup: d.muscleGroup || null, equipment: d.equipment || null } }), onSuccess: () => { setAdding(false); refresh(); } });
  const update = useMutation({ mutationFn: (v: { id: string; body: Record<string, unknown> }) => api(`/gym/exercises/${v.id}`, { method: 'PATCH', body: v.body }), onSuccess: () => { setEditing(null); refresh(); } });

  if (user!.role !== 'GYM_TRAINER' && user!.role !== 'DIRECTOR') return <Navigate to="/gym" replace />;

  return (
    <>
      <PageHeader title="Exercise library">{!adding && <Button onClick={() => setAdding(true)}>Add exercise</Button>}</PageHeader>
      <p className="-mt-3 mb-6 max-w-2xl text-sm text-muted">One library shared by all trainers. Each exercise says what is recorded for a set, so a squat asks for weight and reps while a run asks for time and distance.</p>
      {adding && <div className="mb-6 max-w-3xl"><ExerciseForm initial={empty} submitLabel="Add exercise" pending={create.isPending} error={create.error} onSubmit={(d) => create.mutate(d)} onCancel={() => setAdding(false)} /></div>}

      <div className="mb-4 flex flex-wrap items-center gap-4">
        <input className={cx(inputCls, 'max-w-xs')} type="search" placeholder="Search exercises" aria-label="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#0054A6]" checked={archived} onChange={(e) => setArchived(e.target.checked)} />Show archived</label>
      </div>
      {update.isError && <div className="mb-4"><ErrorNote error={update.error} /></div>}

      {list.isLoading ? <Loading /> : list.isError ? <ErrorNote error={list.error} /> : !list.data?.items.length ? <Empty title={q ? 'No exercises match' : 'The library is empty'}>{q ? undefined : 'Add the first exercise.'}</Empty> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {list.data.items.map((e) => (
            <li key={e.id} className="px-5 py-4">
              {editing === e.id ? (
                <ExerciseForm initial={{ name: e.name, muscleGroup: e.muscleGroup ?? '', equipment: e.equipment ?? '', tracksWeight: e.tracksWeight, tracksReps: e.tracksReps, tracksDuration: e.tracksDuration, tracksDistance: e.tracksDistance }} locked={e.timesLogged > 0}
                  submitLabel="Save changes" pending={update.isPending} error={update.error} onSubmit={(d) => update.mutate({ id: e.id, body: { ...d, muscleGroup: d.muscleGroup || null, equipment: d.equipment || null } })} onCancel={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{e.name}{e.isArchived && <span className="ml-2 rounded bg-[#ECEFEA] px-2 py-0.5 text-xs font-semibold text-muted">Archived</span>}</p>
                    <p className="text-sm text-muted">{[e.muscleGroup, e.equipment, `Records ${measures(e)}`].filter(Boolean).join(', ')}</p>
                    <p className="text-xs text-muted">Added by {e.createdBy}, logged {e.timesLogged} time{e.timesLogged === 1 ? '' : 's'}, in {e.inPlans} plan item{e.inPlans === 1 ? '' : 's'}</p>
                  </div>
                  {e.canEdit && (
                    <div className="flex gap-4 text-sm font-semibold">
                      <button className="text-pitch" onClick={() => setEditing(e.id)}>Edit</button>
                      <button className={e.isArchived ? 'text-pitch' : 'text-brick'} onClick={() => update.mutate({ id: e.id, body: { isArchived: !e.isArchived } })}>{e.isArchived ? 'Restore' : 'Archive'}</button>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
