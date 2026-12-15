import Gallery from './Gallery';
import TeamOD from './TeamOD';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { MedalBadge } from '../components/medals';
import { Button, CompetitionStatusBadge, Empty, ErrorNote, Field, Loading, Tabs, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { COMP_STATUS_LABEL, FIXTURE_STATUS_LABEL, LEVEL_LABEL, MEDAL_LABEL, fmtDateTime, fmtRange, toLocalInput } from '../lib/format';
import type { CompetitionDetail as Comp, EntryRow, FixtureRow, FixtureStatus, Medal } from '../lib/types';

type Tab = 'photos' | 'od' | 'entries' | 'fixtures' | 'results';
const useRefresh = (id: string) => {
  const qc = useQueryClient();
  return () => { void qc.invalidateQueries({ queryKey: ['competition', id] }); void qc.invalidateQueries({ queryKey: ['competitions'] }); };
};

// ───────── entries ─────────
function EntriesTab({ comp }: { comp: Comp }) {
  const refresh = useRefresh(comp.id);
  const [registerNo, setRegisterNo] = useState('');
  const [eventName, setEvent] = useState('');
  const [teamName, setTeam] = useState('');
  const add = useMutation({
    mutationFn: () => api(`/competitions/${comp.id}/entries`, { body: { registerNo, eventName, teamName } }),
    onSuccess: () => { setRegisterNo(''); refresh(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`/competitions/${comp.id}/entries/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  function submit(e: FormEvent) { e.preventDefault(); add.mutate(); }

  return (
    <>
      {comp.canManage && comp.entriesOpen && (
        <form onSubmit={submit} className="mb-6 grid gap-4 rounded-lg border border-line bg-white p-5 sm:grid-cols-[1.2fr_1fr_1fr_auto] sm:items-end">
          <Field label="Register number"><input className={inputCls} required value={registerNo} onChange={(e) => setRegisterNo(e.target.value)} placeholder="RA2611001010001" /></Field>
          <Field label="Event (optional)" hint="For example 100m or Singles"><input className={inputCls} maxLength={80} value={eventName} onChange={(e) => setEvent(e.target.value)} /></Field>
          <Field label="Team (optional)" hint="Team members share one medal"><input className={inputCls} maxLength={80} value={teamName} onChange={(e) => setTeam(e.target.value)} /></Field>
          <Button type="submit" disabled={add.isPending}>Add entry</Button>
          {add.isError && <div className="sm:col-span-4"><ErrorNote error={add.error} /></div>}
        </form>
      )}
      {remove.isError && <div className="mb-4"><ErrorNote error={remove.error} /></div>}
      {comp.entries.length === 0 ? <Empty title="No athletes entered yet">{comp.canManage && comp.entriesOpen ? 'Add athletes who are enrolled in this sport.' : undefined}</Empty> : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-line bg-chalk text-muted">
              <tr><th className="px-4 py-3 font-semibold">Athlete</th><th className="px-4 py-3 font-semibold">Event</th><th className="px-4 py-3 font-semibold">Team</th>{comp.canManage && <th className="px-4 py-3" />}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {comp.entries.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3"><span className="font-semibold">{e.student.user.fullName}</span><span className="block text-xs text-muted">{e.student.registerNo}, {e.student.program}</span></td>
                  <td className="px-4 py-3">{e.eventName || '–'}</td>
                  <td className="px-4 py-3">{e.teamName || '–'}</td>
                  {comp.canManage && <td className="px-4 py-3 text-right">{!e.result && <button className="font-semibold text-brick" onClick={() => remove.mutate(e.id)}>Remove</button>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ───────── fixtures ─────────
function FixtureItem({ comp, f }: { comp: Comp; f: FixtureRow }) {
  const refresh = useRefresh(comp.id);
  const [edit, setEdit] = useState(false);
  const [status, setStatus] = useState<FixtureStatus>(f.status);
  const [our, setOur] = useState(f.ourScore ?? '');
  const [opp, setOpp] = useState(f.opponentScore ?? '');
  const [outcome, setOutcome] = useState(f.outcome ?? '');
  const save = useMutation({
    mutationFn: () => api(`/competitions/${comp.id}/fixtures/${f.id}`, { method: 'PATCH', body: { status, ourScore: our || null, opponentScore: opp || null, outcome: outcome || null } }),
    onSuccess: () => { setEdit(false); refresh(); },
  });
  const del = useMutation({ mutationFn: () => api(`/competitions/${comp.id}/fixtures/${f.id}`, { method: 'DELETE' }), onSuccess: refresh });

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{f.round ? `${f.round}: ` : ''}{f.opponent ? `vs ${f.opponent}` : 'Fixture'}</p>
          <p className="text-sm text-muted">{fmtDateTime(f.scheduledAt)}{f.venue ? `, ${f.venue}` : ''}</p>
        </div>
        <div className="text-right text-sm">
          <p className="text-muted">{FIXTURE_STATUS_LABEL[f.status]}</p>
          {(f.ourScore || f.opponentScore) && <p className="font-display text-2xl font-semibold">{f.ourScore ?? '–'} : {f.opponentScore ?? '–'}{f.outcome && <span className="ml-2 font-sans text-sm">{f.outcome === 'WON' ? 'Won' : f.outcome === 'LOST' ? 'Lost' : 'Draw'}</span>}</p>}
        </div>
      </div>
      {comp.canManage && !edit && (
        <div className="mt-2 flex gap-4 text-sm font-semibold">
          <button className="text-pitch" onClick={() => setEdit(true)}>Update score</button>
          <button className="text-brick" onClick={() => window.confirm('Delete this fixture?') && del.mutate()}>Delete</button>
        </div>
      )}
      {edit && (
        <div className="mt-3 grid gap-3 sm:grid-cols-5 sm:items-end">
          <Field label="Status"><select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as FixtureStatus)}>{Object.entries(FIXTURE_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Our score"><input className={inputCls} maxLength={30} value={our} onChange={(e) => setOur(e.target.value)} /></Field>
          <Field label="Opponent score"><input className={inputCls} maxLength={30} value={opp} onChange={(e) => setOpp(e.target.value)} /></Field>
          <Field label="Outcome"><select className={inputCls} value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}><option value="">Not decided</option><option value="WON">Won</option><option value="LOST">Lost</option><option value="DRAW">Draw</option></select></Field>
          <div className="flex gap-2"><Button disabled={save.isPending} onClick={() => save.mutate()}>Save</Button><Button variant="ghost" onClick={() => setEdit(false)}>Cancel</Button></div>
        </div>
      )}
      {(save.isError || del.isError) && <div className="mt-2"><ErrorNote error={save.error ?? del.error} /></div>}
    </li>
  );
}

function FixturesTab({ comp }: { comp: Comp }) {
  const refresh = useRefresh(comp.id);
  const [adding, setAdding] = useState(false);
  const [round, setRound] = useState('');
  const [opponent, setOpponent] = useState('');
  const [venue, setVenue] = useState('');
  const [at, setAt] = useState(() => toLocalInput(new Date(new Date(comp.startDate).getTime() + 9 * 3600_000)));
  const add = useMutation({
    mutationFn: () => api(`/competitions/${comp.id}/fixtures`, { body: { round: round || null, opponent: opponent || null, venue: venue || null, scheduledAt: new Date(at).toISOString() } }),
    onSuccess: () => { setAdding(false); setRound(''); setOpponent(''); setVenue(''); refresh(); },
  });
  function submit(e: FormEvent) { e.preventDefault(); add.mutate(); }

  return (
    <>
      {comp.canManage && comp.status !== 'CANCELLED' && (adding ? (
        <form onSubmit={submit} className="mb-6 grid gap-4 rounded-lg border border-line bg-white p-5 sm:grid-cols-2">
          <Field label="Round"><input className={inputCls} maxLength={60} value={round} onChange={(e) => setRound(e.target.value)} placeholder="Quarter-final" /></Field>
          <Field label="Opponent"><input className={inputCls} maxLength={120} value={opponent} onChange={(e) => setOpponent(e.target.value)} /></Field>
          <Field label="Date and time"><input className={inputCls} type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} /></Field>
          <Field label="Venue"><input className={inputCls} maxLength={120} value={venue} onChange={(e) => setVenue(e.target.value)} /></Field>
          <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={add.isPending}>Add fixture</Button><Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button></div>
          {add.isError && <div className="sm:col-span-2"><ErrorNote error={add.error} /></div>}
        </form>
      ) : <div className="mb-4"><Button onClick={() => setAdding(true)}>Add fixture</Button></div>)}
      {comp.fixtures.length === 0 ? <Empty title="No fixtures yet" /> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">{comp.fixtures.map((f) => <FixtureItem key={f.id} comp={comp} f={f} />)}</ul>
      )}
    </>
  );
}

// ───────── results ─────────
interface Draft { rank: string; medal: Medal; score: string }
const MEDAL_RANK: Record<Medal, string> = { GOLD: '1', SILVER: '2', BRONZE: '3', NONE: '' };
const fromEntry = (e: EntryRow): Draft => ({ rank: e.result?.rank?.toString() ?? '', medal: e.result?.medal ?? 'NONE', score: e.result?.score ?? '' });

function ResultsTab({ comp }: { comp: Comp }) {
  const refresh = useRefresh(comp.id);
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const touchedRef = useRef(touched);
  touchedRef.current = touched;

  // Reload from the server unless the coach has unsaved edits
  useEffect(() => {
    if (touchedRef.current.size === 0) setDraft(Object.fromEntries(comp.entries.map((e) => [e.id, fromEntry(e)])));
  }, [comp.entries]);

  const save = useMutation({
    mutationFn: () =>
      api(`/competitions/${comp.id}/results`, {
        method: 'PUT',
        // Only changed rows are sent: re-sending an untouched verified result would send it back for verification
        body: { results: [...touched].map((id) => { const d = draft[id]; return { entryId: id, medal: d.medal, rank: d.rank ? Number(d.rank) : null, score: d.score || null }; }) },
      }),
    onSuccess: () => { setTouched(new Set()); refresh(); },
  });
  const verify = useMutation({ mutationFn: () => api<{ verified: number }>(`/competitions/${comp.id}/results/verify`, { method: 'POST', body: {} }), onSuccess: refresh });

  if (!comp.resultsOpen) return <Empty title="Results open once the competition is ongoing">Move the competition to Ongoing or Completed to record results.</Empty>;
  if (comp.entries.length === 0) return <Empty title="No entries to record results for" />;

  const edit = (entry: EntryRow, patch: Partial<Draft>) => {
    // Team members share one result, so an edit applies to everyone in the same team and event
    const mates = entry.teamName ? comp.entries.filter((x) => x.teamName === entry.teamName && x.eventName === entry.eventName) : [entry];
    setDraft((d) => {
      const next = { ...d };
      for (const m of mates) {
        const cur = next[m.id] ?? fromEntry(m);
        const merged = { ...cur, ...patch };
        if (patch.medal && patch.medal !== 'NONE') merged.rank = MEDAL_RANK[patch.medal];
        next[m.id] = merged;
      }
      return next;
    });
    setTouched((t) => new Set([...t, ...mates.map((m) => m.id)]));
  };
  const pending = comp.entries.filter((e) => e.result && !e.result.verifiedAt && !touched.has(e.id)).length;

  return (
    <>
      <p className="mb-3 text-sm text-muted">
        {comp.isDirector ? 'Results you save are verified immediately.' : 'Results you save go to the Director for verification before they count in official figures.'}
        {' '}Team members share one result and count as one medal for the university.
      </p>
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-line bg-chalk text-muted">
            <tr><th className="px-4 py-3 font-semibold">Athlete</th><th className="px-4 py-3 font-semibold">Event and team</th><th className="px-4 py-3 font-semibold">Rank</th><th className="px-4 py-3 font-semibold">Medal</th><th className="px-4 py-3 font-semibold">Score or time</th><th className="px-4 py-3 font-semibold">Verification</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {comp.entries.map((e) => {
              const d = draft[e.id] ?? fromEntry(e);
              return (
                <tr key={e.id}>
                  <td className="px-4 py-3"><span className="font-semibold">{e.student.user.fullName}</span><span className="block text-xs text-muted">{e.student.registerNo}</span></td>
                  <td className="px-4 py-3 text-muted">{[e.eventName, e.teamName].filter(Boolean).join(', ') || '–'}</td>
                  {comp.canManage ? (
                    <>
                      <td className="px-4 py-3"><input className={`${inputCls} w-20 py-1.5`} type="number" min={1} max={999} aria-label={`Rank for ${e.student.user.fullName}`} value={d.rank} onChange={(ev) => edit(e, { rank: ev.target.value })} /></td>
                      <td className="px-4 py-3"><select className={`${inputCls} w-32 py-1.5`} aria-label={`Medal for ${e.student.user.fullName}`} value={d.medal} onChange={(ev) => edit(e, { medal: ev.target.value as Medal })}>{Object.entries(MEDAL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
                      <td className="px-4 py-3"><input className={`${inputCls} w-36 py-1.5`} maxLength={60} aria-label={`Score for ${e.student.user.fullName}`} value={d.score} onChange={(ev) => edit(e, { score: ev.target.value })} /></td>
                    </>
                  ) : (
                    <>
                      <td className="px-4 py-3">{e.result?.rank ?? '–'}</td>
                      <td className="px-4 py-3">{e.result ? <MedalBadge medal={e.result.medal} /> : '–'}</td>
                      <td className="px-4 py-3">{e.result?.score ?? '–'}</td>
                    </>
                  )}
                  <td className="px-4 py-3 text-xs font-semibold">
                    {touched.has(e.id) ? <span className="text-whistle-ink">Unsaved</span> : !e.result ? <span className="text-muted">No result</span> : e.result.verifiedAt ? <span className="text-pitch">Verified</span> : <span className="text-whistle-ink">Awaiting verification</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {comp.canManage && <Button disabled={touched.size === 0 || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : `Save results${touched.size ? ` (${touched.size})` : ''}`}</Button>}
        {comp.isDirector && pending > 0 && touched.size === 0 && <Button variant="secondary" disabled={verify.isPending} onClick={() => verify.mutate()}>{verify.isPending ? 'Verifying…' : `Verify ${pending} pending result${pending > 1 ? 's' : ''}`}</Button>}
        {touched.size > 0 && <Button variant="ghost" onClick={() => { setTouched(new Set()); setDraft(Object.fromEntries(comp.entries.map((e) => [e.id, fromEntry(e)]))); }}>Discard changes</Button>}
      </div>
      {(save.isError || verify.isError) && <div className="mt-3"><ErrorNote error={save.error ?? verify.error} /></div>}
    </>
  );
}

// ───────── page ─────────
export default function CompetitionDetail() {
  const { id = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const refresh = useRefresh(id);
  const q = useQuery({ queryKey: ['competition', id], queryFn: () => api<Comp>(`/competitions/${id}`) });
  const move = useMutation({ mutationFn: (status: string) => api(`/competitions/${id}`, { method: 'PATCH', body: { status } }), onSuccess: refresh });

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <><Link to="/competitions" className="text-sm font-semibold text-pitch">Back to competitions</Link><div className="mt-4"><ErrorNote error={q.error} /></div></>;
  const c = q.data;
  const raw = sp.get('tab') as Tab | null;
  const tab: Tab = raw === 'photos' || raw === 'od' || raw === 'fixtures' || raw === 'results' ? raw : 'entries';

  return (
    <>
      <Link to="/competitions" className="text-sm font-semibold text-pitch">Back to competitions</Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl">{c.name}</h1>
          <p className="mt-1 text-sm text-muted">{[c.sport.name, LEVEL_LABEL[c.level], c.academicYear.label, fmtRange(c.startDate, c.endDate), c.venue, c.city, c.host && `Host: ${c.host}`].filter(Boolean).join(', ')}</p>
        </div>
        <CompetitionStatusBadge status={c.status} />
      </div>
      {c.nextStatuses.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Move to:</span>
          {c.nextStatuses.map((s) => (
            <Button key={s} variant={s === 'CANCELLED' ? 'danger' : 'secondary'} className="py-1.5" disabled={move.isPending}
              onClick={() => (s !== 'CANCELLED' || window.confirm('Cancel this competition? Entered athletes will be notified.')) && move.mutate(s)}>
              {COMP_STATUS_LABEL[s]}
            </Button>
          ))}
        </div>
      )}
      {move.isError && <div className="mb-4"><ErrorNote error={move.error} /></div>}
      <Tabs<Tab> value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} tabs={[{ id: 'entries', label: `Entries (${c.entries.length})` }, { id: 'fixtures', label: `Fixtures (${c.fixtures.length})` }, { id: 'results', label: 'Results' }, { id: 'photos', label: 'Photos' }, ...(c.canManage ? [{ id: 'od' as const, label: 'Team OD' }] : [])]} />
      {tab === 'photos' && <Gallery key={c.id} competitionId={c.id} manage={c.canManage} />}
      {tab === 'od' && c.canManage && <TeamOD key={c.id} comp={c} />}
      {tab === 'entries' && <EntriesTab comp={c} />}
      {tab === 'fixtures' && <FixturesTab comp={c} />}
      {tab === 'results' && <ResultsTab comp={c} />}
    </>
  );
}
