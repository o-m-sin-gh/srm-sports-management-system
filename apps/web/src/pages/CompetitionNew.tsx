import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ErrorNote, Field, Loading, PageHeader, inputCls } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { LEVEL_LABEL } from '../lib/format';
import type { CompetitionLevel, SportSummary } from '../lib/types';

export default function CompetitionNew() {
  const { user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [sp] = useSearchParams();
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: SportSummary[] }>('/sports') });
  const [sportId, setSportId] = useState(sp.get('sportId') ?? '');
  const [name, setName] = useState('');
  const [level, setLevel] = useState<CompetitionLevel>('INTER_UNIVERSITY');
  const [host, setHost] = useState('');
  const [venue, setVenue] = useState('');
  const [city, setCity] = useState('');
  const [startDate, setStart] = useState('');
  const [endDate, setEnd] = useState('');

  const create = useMutation({
    mutationFn: () => api<{ id: string }>('/competitions', { body: { sportId, name, level, host: host || undefined, venue: venue || undefined, city: city || undefined, startDate, endDate } }),
    onSuccess: (c) => { void qc.invalidateQueries({ queryKey: ['competitions'] }); nav(`/competitions/${c.id}`); },
  });

  if (!['DIRECTOR','ADMIN'].includes(user!.role) && user!.role !== 'COACH') return <Navigate to="/competitions" replace />;
  if (sports.isLoading) return <Loading />;
  const issues = create.error instanceof ApiError ? create.error.issues : [];
  const err = (p: string) => issues.find((i) => i.path === p)?.message;
  function submit(e: FormEvent) { e.preventDefault(); create.mutate(); }

  return (
    <>
      <PageHeader title="New competition" />
      <form onSubmit={submit} className="max-w-2xl space-y-5">
        {create.isError && issues.length === 0 ? <ErrorNote error={create.error} /> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Sport" error={err('sportId')}>
            <select className={inputCls} required value={sportId} onChange={(e) => setSportId(e.target.value)}>
              <option value="">Select a sport</option>
              {sports.data?.items.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Level">
            <select className={inputCls} value={level} onChange={(e) => setLevel(e.target.value as CompetitionLevel)}>
              {Object.entries(LEVEL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Competition name" error={err('name')}><input className={inputCls} required minLength={3} maxLength={150} value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: South Zone Inter-University Football" /></Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Starts" error={err('startDate')}><input className={inputCls} type="date" required value={startDate} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Ends" error={err('endDate')}><input className={inputCls} type="date" required min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Host"><input className={inputCls} maxLength={120} value={host} onChange={(e) => setHost(e.target.value)} /></Field>
          <Field label="Venue"><input className={inputCls} maxLength={120} value={venue} onChange={(e) => setVenue(e.target.value)} /></Field>
          <Field label="City"><input className={inputCls} maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} /></Field>
        </div>
        <div className="flex gap-3">
          <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create competition'}</Button>
          <Button type="button" variant="secondary" onClick={() => nav(-1)}>Cancel</Button>
        </div>
      </form>
    </>
  );
}
