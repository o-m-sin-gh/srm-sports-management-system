import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ErrorNote, Field, Loading, cx, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { fmtDateTime, fmtDuration, fmtTarget } from '../lib/format';
import type { ExerciseLite, GymSessionDetail, LibraryExercise } from '../lib/types';

interface SetDraft { weight: string; reps: string; duration: string; distance: string }
interface Block { exerciseId: string; sets: SetDraft[] }
const emptySet = (): SetDraft => ({ weight: '', reps: '', duration: '', distance: '' });
const isEmpty = (s: SetDraft) => !s.weight && !s.reps && !s.duration && !s.distance;
const parse = (s: string) => {
  if (s.trim() === '') return null;
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error('Some values are not numbers. Check the sets and try again.');
  return n;
};

export default function GymSession() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['gym', 'session', id], queryFn: () => api<GymSessionDetail>(`/gym/sessions/${id}`) });
  const canEdit = q.data?.canEdit ?? false;
  const library = useQuery({ queryKey: ['gym', 'exercises', 'active'], queryFn: () => api<{ items: LibraryExercise[] }>('/gym/exercises'), enabled: canEdit });

  const [blocks, setBlocks] = useState<Block[]>([]);
  const [extra, setExtra] = useState<Record<string, ExerciseLite>>({});
  const [durationMin, setDuration] = useState('');
  const [notes, setNotes] = useState('');
  const [dirty, setDirty] = useState(false);
  const [localError, setLocalError] = useState('');
  const dirtyRef = useRef(false);
  const touch = () => { dirtyRef.current = true; setDirty(true); };

  // Build the editable blocks from the server state, unless there are unsaved edits
  useEffect(() => {
    const d = q.data;
    if (!d || dirtyRef.current) return;
    const order: string[] = [];
    for (const i of d.plan?.items ?? []) if (!order.includes(i.exerciseId)) order.push(i.exerciseId);
    for (const s of d.sets) if (!order.includes(s.exerciseId)) order.push(s.exerciseId);
    setBlocks(order.map((exerciseId) => {
      const logged = d.sets.filter((s) => s.exerciseId === exerciseId).sort((a, b) => a.setNumber - b.setNumber);
      if (logged.length) return { exerciseId, sets: logged.map((s) => ({ weight: s.weightKg?.toString() ?? '', reps: s.reps?.toString() ?? '', duration: s.durationSec?.toString() ?? '', distance: s.distanceM?.toString() ?? '' })) };
      const target = d.plan?.items.find((i) => i.exerciseId === exerciseId);
      return { exerciseId, sets: Array.from({ length: Math.max(1, target?.targetSets ?? 1) }, emptySet) };
    }));
    setDuration(d.durationMin?.toString() ?? ''); setNotes(d.notes ?? '');
  }, [q.data]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const exMap = new Map<string, ExerciseLite>([...(q.data?.exercises ?? []).map((e) => [e.id, e] as const), ...Object.entries(extra)]);
  const target = (exerciseId: string) => q.data?.plan?.items.find((i) => i.exerciseId === exerciseId);

  const save = useMutation({
    mutationFn: (complete: boolean) => {
      const sets = blocks.flatMap((b) => {
        let n = 0;
        return b.sets.filter((s) => !isEmpty(s)).map((s) => ({ exerciseId: b.exerciseId, setNumber: ++n, reps: parse(s.reps), weightKg: parse(s.weight), durationSec: parse(s.duration), distanceM: parse(s.distance) }));
      });
      return api(`/gym/sessions/${id}/log`, { method: 'PUT', body: { sets, complete, durationMin: parse(durationMin), notes: notes || null } });
    },
    onSuccess: () => { dirtyRef.current = false; setDirty(false); void qc.invalidateQueries({ queryKey: ['gym'] }); },
  });
  const del = useMutation({
    mutationFn: () => api(`/gym/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['gym'] }); nav(`/gym/athletes/${q.data!.studentId}?tab=sessions`); },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorNote error={q.error} />;
  const d = q.data;
  const isStudent = user!.role === 'STUDENT';
  const back = isStudent ? '/my-gym' : `/gym/athletes/${d.studentId}?tab=sessions`;
  const used = new Set(blocks.map((b) => b.exerciseId));
  const addable = (library.data?.items ?? []).filter((e) => !used.has(e.id));

  const setField = (bi: number, si: number, patch: Partial<SetDraft>) => { setBlocks((bs) => bs.map((b, i) => (i !== bi ? b : { ...b, sets: b.sets.map((s, j) => (j === si ? { ...s, ...patch } : s)) }))); touch(); setLocalError(''); };
  const addSet = (bi: number) => { setBlocks((bs) => bs.map((b, i) => (i !== bi ? b : { ...b, sets: [...b.sets, b.sets.length ? { ...b.sets[b.sets.length - 1] } : emptySet()] }))); touch(); };
  const removeSet = (bi: number, si: number) => { setBlocks((bs) => bs.map((b, i) => (i !== bi ? b : { ...b, sets: b.sets.filter((_, j) => j !== si) }))); touch(); };
  const run = (complete: boolean) => { setLocalError(''); try { blocks.forEach((b) => b.sets.forEach((s) => (parse(s.reps), parse(s.weight), parse(s.duration), parse(s.distance)))); } catch (e) { return setLocalError((e as Error).message); } save.mutate(complete); };

  return (
    <>
      <Link to={back} className="text-sm font-semibold text-pitch">Back to {isStudent ? 'my gym' : d.athlete.name}</Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl">{isStudent ? 'Gym session' : `${d.athlete.name}, gym session`}</h1>
          <p className="mt-1 text-sm text-muted">{fmtDateTime(d.scheduledAt)}{d.plan ? `, ${d.plan.title}` : ', no plan linked'}</p>
        </div>
        <span className={cx('rounded px-2 py-0.5 text-xs font-semibold', d.completedAt ? 'bg-pitch-soft text-pitch' : 'bg-[#ECEFEA]')}>{d.completedAt ? `Completed ${fmtDateTime(d.completedAt)}` : 'Not completed'}</span>
      </div>

      {blocks.length === 0 && !canEdit && <p className="text-sm text-muted">No sets have been recorded for this session.</p>}

      <div className="space-y-5">
        {blocks.map((b, bi) => {
          const ex = exMap.get(b.exerciseId);
          if (!ex) return null;
          const t = target(b.exerciseId);
          const cols = [ex.tracksWeight && 'weight', ex.tracksReps && 'reps', ex.tracksDuration && 'duration', ex.tracksDistance && 'distance'].filter(Boolean) as (keyof SetDraft)[];
          const label: Record<keyof SetDraft, string> = { weight: 'Weight (kg)', reps: 'Reps', duration: 'Time (seconds)', distance: 'Distance (m)' };
          const shown = canEdit ? b.sets : b.sets.filter((s) => !isEmpty(s));
          if (!canEdit && shown.length === 0) return null;
          return (
            <section key={b.exerciseId} className="rounded-lg border border-line bg-white">
              <div className="border-b border-line px-5 py-3">
                <h2 className="text-xl">{ex.name}</h2>
                {t && <p className="text-sm text-muted">Target: {fmtTarget(t)}</p>}
              </div>
              <table className="w-full text-left text-sm">
                <thead className="text-muted"><tr><th className="w-16 px-5 py-2 font-semibold">Set</th>{cols.map((c) => <th key={c} className="px-2 py-2 font-semibold">{label[c]}</th>)}{canEdit && <th className="w-20" />}</tr></thead>
                <tbody className="divide-y divide-line">
                  {shown.map((s, si) => (
                    <tr key={si}>
                      <td className="px-5 py-2 font-semibold">{si + 1}</td>
                      {cols.map((c) => (
                        <td key={c} className="px-2 py-2">
                          {canEdit ? (
                            <input className={`${inputCls} max-w-[9rem] py-1.5`} inputMode="decimal" aria-label={`${ex.name}, set ${si + 1}, ${label[c]}`} value={s[c]} onChange={(e) => setField(bi, si, { [c]: e.target.value })}
                              placeholder={c === 'reps' && t?.targetReps ? String(t.targetReps) : c === 'weight' && t?.targetWeight != null ? String(t.targetWeight) : ''} />
                          ) : c === 'duration' && s.duration ? fmtDuration(Number(s.duration)) : s[c] || '–'}
                        </td>
                      ))}
                      {canEdit && <td className="px-2 py-2 text-right"><button className="text-xs font-semibold text-brick" onClick={() => removeSet(bi, si)}>Remove</button></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              {canEdit && (
                <div className="flex gap-4 px-5 py-3 text-sm font-semibold">
                  <button className="text-pitch" onClick={() => addSet(bi)}>Add set</button>
                  {!target(b.exerciseId) && <button className="text-brick" onClick={() => { setBlocks((bs) => bs.filter((_, i) => i !== bi)); touch(); }}>Remove exercise</button>}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {canEdit && (
        <>
          <div className="mt-5 flex flex-wrap items-end gap-3">
            <div className="min-w-[220px]">
              <Field label="Add another exercise">
                <select className={inputCls} value="" onChange={(e) => {
                  const ex = library.data?.items.find((x) => x.id === e.target.value);
                  if (!ex) return;
                  setExtra((m) => ({ ...m, [ex.id]: ex })); setBlocks((bs) => [...bs, { exerciseId: ex.id, sets: [emptySet()] }]); touch();
                }}>
                  <option value="">Select from the library</option>
                  {addable.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </Field>
            </div>
          </div>

          <div className="mt-6 grid max-w-2xl gap-4 sm:grid-cols-[160px_1fr]">
            <Field label="Duration (minutes)"><input className={inputCls} inputMode="numeric" value={durationMin} onChange={(e) => { setDuration(e.target.value); touch(); }} /></Field>
            <Field label="Session notes"><input className={inputCls} maxLength={500} value={notes} onChange={(e) => { setNotes(e.target.value); touch(); }} /></Field>
          </div>

          {(localError || save.isError || del.isError) && <div className="mt-4 max-w-2xl"><ErrorNote error={localError ? new Error(localError) : save.error ?? del.error} /></div>}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {d.completedAt ? (
              <Button disabled={save.isPending || !dirty} onClick={() => run(false)}>{save.isPending ? 'Saving…' : 'Save changes'}</Button>
            ) : (
              <>
                <Button variant="secondary" disabled={save.isPending || !dirty} onClick={() => run(false)}>Save progress</Button>
                <Button disabled={save.isPending} onClick={() => run(true)}>{save.isPending ? 'Saving…' : 'Save and complete session'}</Button>
              </>
            )}
            {!d.sets.length && <Button variant="ghost" className="text-brick" onClick={() => window.confirm('Delete this session?') && del.mutate()}>Delete session</Button>}
            {!dirty && save.isSuccess && <span className="text-sm font-semibold text-pitch" role="status">Saved</span>}
          </div>
          <p className="mt-3 max-w-2xl text-xs text-muted">Empty rows are skipped. Set numbers are assigned in order.</p>
        </>
      )}

      {!canEdit && (d.notes || d.durationMin) && (
        <p className="mt-6 text-sm text-muted">{d.durationMin ? `Duration: ${d.durationMin} minutes. ` : ''}{d.notes}</p>
      )}
    </>
  );
}
