import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ErrorNote, Field, Loading, PageHeader, inputCls } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { DAY_LABEL } from '../lib/format';
import type { GymAthleteDetail, LibraryExercise, PlanDetail } from '../lib/types';

interface Row { key: number; exerciseId: string; day: string; sets: string; reps: string; weight: string; rest: string }
let nextKey = 1;
const blank = (): Row => ({ key: nextKey++, exerciseId: '', day: '', sets: '', reps: '', weight: '', rest: '' });
const int = (s: string) => (s.trim() === '' ? null : Number(s));

export default function GymPlanForm() {
  const { id } = useParams(); // present when editing
  const [sp] = useSearchParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();

  const existing = useQuery({ queryKey: ['gym', 'plan', id], queryFn: () => api<PlanDetail>(`/gym/plans/${id}`), enabled: !!id });
  const studentId = id ? existing.data?.studentId : sp.get('studentId') ?? undefined;
  const athlete = useQuery({ queryKey: ['gym', 'athlete', studentId], queryFn: () => api<GymAthleteDetail>(`/gym/athletes/${studentId}`), enabled: !!studentId && !id });
  const library = useQuery({ queryKey: ['gym', 'exercises', 'active'], queryFn: () => api<{ items: LibraryExercise[] }>('/gym/exercises') });

  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [startDate, setStart] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEnd] = useState('');
  const [rows, setRows] = useState<Row[]>([blank()]);

  useEffect(() => {
    const p = existing.data;
    if (!p) return;
    setTitle(p.title); setGoal(p.goal ?? ''); setStart(p.startDate.slice(0, 10)); setEnd(p.endDate?.slice(0, 10) ?? '');
    setRows(p.items.map((i) => ({ key: nextKey++, exerciseId: i.exerciseId, day: i.dayOfWeek?.toString() ?? '', sets: i.targetSets?.toString() ?? '', reps: i.targetReps?.toString() ?? '', weight: i.targetWeight?.toString() ?? '', rest: i.restSeconds?.toString() ?? '' })));
  }, [existing.data]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title, goal: goal || null, startDate, endDate: endDate || null,
        items: rows.map((r) => ({ exerciseId: r.exerciseId, dayOfWeek: int(r.day), targetSets: int(r.sets), targetReps: int(r.reps), targetWeight: int(r.weight), restSeconds: int(r.rest) })),
      };
      return id ? api(`/gym/plans/${id}`, { method: 'PUT', body }) : api('/gym/plans', { body: { ...body, studentId } });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['gym'] }); nav(`/gym/athletes/${studentId}?tab=plans`); },
  });
  const del = useMutation({
    mutationFn: () => api(`/gym/plans/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['gym'] }); nav(`/gym/athletes/${studentId}?tab=plans`); },
  });

  if (user!.role !== 'GYM_TRAINER' && user!.role !== 'DIRECTOR') return <Navigate to="/gym" replace />;
  if (!id && !studentId) return <Navigate to="/gym" replace />;
  if (library.isLoading || (id && existing.isLoading)) return <Loading />;
  if (existing.isError) return <ErrorNote error={existing.error} />;
  if (id && existing.data && !existing.data.canEdit) return <ErrorNote error={new Error('Only the trainer who created this plan, or the Director, can edit it.')} />;

  const exercises = library.data?.items ?? [];
  const issues = save.error instanceof ApiError ? save.error.issues : [];
  const upd = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => setRows((rs) => { const n = [...rs]; const j = i + d; if (j < 0 || j >= n.length) return rs; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const who = existing.data?.athlete ?? (athlete.data && { name: athlete.data.athlete.name, registerNo: athlete.data.athlete.registerNo });
  function submit(e: FormEvent) { e.preventDefault(); save.mutate(); }

  return (
    <>
      <PageHeader title={id ? 'Edit plan' : 'New plan'} />
      {who && <p className="-mt-3 mb-6 text-sm text-muted">For {who.name}, {who.registerNo}</p>}
      <form onSubmit={submit} className="max-w-4xl space-y-5">
        {save.isError && issues.length === 0 ? <ErrorNote error={save.error} /> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Title" error={issues.find((i) => i.path === 'title')?.message}><input className={inputCls} required minLength={3} maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: Pre-season strength" /></Field>
          <Field label="Goal (optional)"><input className={inputCls} maxLength={300} value={goal} onChange={(e) => setGoal(e.target.value)} /></Field>
          <Field label="Starts"><input className={inputCls} type="date" required value={startDate} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Ends (optional)" error={issues.find((i) => i.path === 'endDate')?.message}><input className={inputCls} type="date" min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>

        <fieldset>
          <legend className="mb-2 text-xl font-display font-semibold">Exercises</legend>
          <ol className="space-y-3">
            {rows.map((r, i) => {
              const ex = exercises.find((e) => e.id === r.exerciseId);
              const numeric = (k: keyof Row, label: string, enabled: boolean, step = '1') => (
                <label className={enabled ? '' : 'opacity-40'}><span className="mb-1 block text-xs font-semibold">{label}</span><input className={`${inputCls} py-1.5`} type="number" min={0} step={step} disabled={!enabled} value={enabled ? r[k] : ''} onChange={(e) => upd(r.key, { [k]: e.target.value })} /></label>
              );
              return (
                <li key={r.key} className="rounded-lg border border-line bg-white p-4">
                  <div className="grid gap-3 sm:grid-cols-[1.6fr_1fr]">
                    <label><span className="mb-1 block text-xs font-semibold">Exercise {i + 1}</span>
                      <select className={`${inputCls} py-1.5`} required value={r.exerciseId} onChange={(e) => upd(r.key, { exerciseId: e.target.value })}>
                        <option value="">Select an exercise</option>
                        {exercises.map((e) => <option key={e.id} value={e.id}>{e.name}{e.muscleGroup ? ` (${e.muscleGroup})` : ''}</option>)}
                      </select>
                    </label>
                    <label><span className="mb-1 block text-xs font-semibold">Day (optional)</span>
                      <select className={`${inputCls} py-1.5`} value={r.day} onChange={(e) => upd(r.key, { day: e.target.value })}><option value="">Any day</option>{DAY_LABEL.map((d, k) => <option key={d} value={k}>{d}</option>)}</select>
                    </label>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {numeric('sets', 'Sets', true)}
                    {numeric('reps', 'Reps', !ex || ex.tracksReps)}
                    {numeric('weight', 'Weight (kg)', !ex || ex.tracksWeight, '0.5')}
                    {numeric('rest', 'Rest (seconds)', true)}
                  </div>
                  <div className="mt-3 flex gap-4 text-sm font-semibold">
                    <button type="button" className="text-pitch disabled:text-muted" disabled={i === 0} onClick={() => move(i, -1)}>Move up</button>
                    <button type="button" className="text-pitch disabled:text-muted" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>Move down</button>
                    <button type="button" className="text-brick disabled:text-muted" disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>Remove</button>
                  </div>
                </li>
              );
            })}
          </ol>
          <Button type="button" variant="secondary" className="mt-3" onClick={() => setRows([...rows, blank()])}>Add exercise</Button>
        </fieldset>

        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : id ? 'Save plan' : 'Create plan'}</Button>
          <Button type="button" variant="secondary" onClick={() => nav(-1)}>Cancel</Button>
          {id && existing.data && existing.data.sessionCount === 0 && <Button type="button" variant="ghost" className="text-brick" onClick={() => window.confirm('Delete this plan?') && del.mutate()}>Delete plan</Button>}
        </div>
        {del.isError && <ErrorNote error={del.error} />}
      </form>
    </>
  );
}
