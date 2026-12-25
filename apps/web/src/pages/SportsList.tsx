import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Empty, ErrorNote, Field, Loading, PageHeader, inputCls } from '../components/ui';
import { ApiError, api } from '../lib/api';
import type { SportSummary } from '../lib/types';

export default function SportsList() {
  const { user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const isDirector = ['DIRECTOR','ADMIN'].includes(user!.role);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');

  const q = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: SportSummary[] }>('/sports') });
  const create = useMutation({
    mutationFn: () => api<{ id: string }>('/sports', { body: { name, category: category || undefined } }),
    onSuccess: (s) => { void qc.invalidateQueries({ queryKey: ['sports'] }); nav(`/sports/${s.id}?tab=coaches`); },
  });

  if (user!.role === 'STUDENT') return <Navigate to="/my-sports" replace />;
  const issues = create.error instanceof ApiError ? create.error.issues : [];

  function submit(e: FormEvent) { e.preventDefault(); create.mutate(); }

  return (
    <>
      <PageHeader title="Sports">
        {isDirector && !adding && <Button onClick={() => setAdding(true)}>Add sport</Button>}
      </PageHeader>

      {adding && (
        <form onSubmit={submit} className="mb-6 grid max-w-2xl gap-4 rounded-lg border border-line bg-white p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Sport name" error={issues.find((i) => i.path === 'name')?.message}>
            <input className={inputCls} required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Category" hint="For example Team or Individual">
            <input className={inputCls} maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={create.isPending}>Add sport</Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
          {create.isError && issues.length === 0 && <div className="sm:col-span-3"><ErrorNote error={create.error} /></div>}
        </form>
      )}

      {q.isLoading ? <Loading /> : q.isError ? <ErrorNote error={q.error} /> : !q.data?.items.length ? (
        <Empty title="No sports to show">
          {isDirector ? 'Add the first sport to get started.' : 'You are not assigned to any sport yet. Ask the Director to assign you.'}
        </Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-line bg-chalk text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Sport</th>
                <th className="px-4 py-3 font-semibold">Coaches</th>
                <th className="px-4 py-3 text-right font-semibold">Active athletes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {q.data.items.map((s) => (
                <tr key={s.id} className="hover:bg-pitch-soft">
                  <td className="px-4 py-3">
                    <Link to={`/sports/${s.id}`} className="font-semibold text-pitch hover:underline">{s.name}</Link>
                    <span className="block text-xs text-muted">{[s.category, !s.isActive && 'Inactive'].filter(Boolean).join(', ')}</span>
                  </td>
                  <td className="px-4 py-3">{s.coaches.length ? s.coaches.map((c) => c.fullName).join(', ') : <span className="text-muted">No coach assigned</span>}</td>
                  <td className="px-4 py-3 text-right font-display text-xl font-semibold">{s.activeAthletes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
