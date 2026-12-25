import { useAuth } from '../auth/AuthContext';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, ErrorNote, inputCls, Loading } from '../components/ui';
import { api } from '../lib/api';
import { fmtRange, STATUS_LABEL } from '../lib/format';
import type { ApplicationStatus, CompetitionDetail, EntryRow } from '../lib/types';

type RequestRow = {
  batchId: string; referenceNo: string; student: Pick<EntryRow['student'], 'registerNo' | 'user'>;
  fromDate: string; toDate: string; status: ApplicationStatus;
};

export default function TeamOD({ comp }: { comp: CompetitionDetail }) {
  const coach = useAuth().user?.role === 'COACH';
  const [team, setTeam] = useState('');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [fromDate, setFrom] = useState(comp.startDate.slice(0, 10));
  const [toDate, setTo] = useState(comp.endDate.slice(0, 10));
  const [reason, setReason] = useState('Representing SRM at ' + comp.name + ' (' + comp.sport.name + ').');
  const teams = [...new Set(comp.entries.map(e => e.teamName).filter(Boolean))];
  const players = new Map(comp.entries.filter(e => !team || e.teamName === team).map(e => [e.student.id, e.student]));
  const studentIds = [...players.keys()].filter(id => !excluded.includes(id));
  const path = '/competitions/' + comp.id + '/od';
  const qc = useQueryClient();
  const history = useQuery({ queryKey: ['team-od', comp.id], queryFn: () => api<RequestRow[]>(path) });
  const submit = useMutation({
    mutationFn: () => api(path, { body: { studentIds, fromDate, toDate, reason } }),
    onSuccess: async () => {
      setExcluded([...players.keys()]);
      await Promise.all(['team-od', 'applications'].map(key => qc.invalidateQueries({ queryKey: [key] })));
    },
  });
  const batches = new Map<string, RequestRow[]>();
  for (const row of history.data ?? []) {
    if (!batches.has(row.batchId)) batches.set(row.batchId, []);
    batches.get(row.batchId)!.push(row);
  }

  return <div className="space-y-5">
    {coach && comp.status !== 'CANCELLED' && (comp.entries.length === 0
      ? <p>Add participants in Entries before requesting OD.</p>
      : <form className="space-y-4 rounded-xl border border-line bg-white p-5 text-sm" onSubmit={e => { e.preventDefault(); submit.mutate(); }}>
        <h2 className="text-2xl">Request team OD</h2>
        <p>Each player will receive an individual application for Director review.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>Team<select className={inputCls} value={team} onChange={e => { setTeam(e.target.value); setExcluded([]); }}>
            <option value="">All participants</option>{teams.map(t => <option key={t}>{t}</option>)}
          </select></label>
          <label>From<input required className={inputCls} type="date" value={fromDate} onChange={e => setFrom(e.target.value)} /></label>
          <label>To<input required className={inputCls} type="date" min={fromDate} value={toDate} onChange={e => setTo(e.target.value)} /></label>
        </div>
        <label className="block">Reason<textarea required minLength={10} maxLength={4000} className={inputCls} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <label className="flex gap-2 font-semibold"><input type="checkbox" checked={studentIds.length === players.size}
          onChange={e => setExcluded(e.target.checked ? [] : [...players.keys()])} />Select all ({players.size})</label>
        <div className="grid max-h-72 gap-3 overflow-auto p-1 sm:grid-cols-2">
          {[...players].map(([id, p]) => <label className="flex gap-2" key={id}>
            <input type="checkbox" checked={!excluded.includes(id)} onChange={e => setExcluded(e.target.checked
              ? excluded.filter(x => x !== id) : [...excluded, id])} />
            {p.user.fullName} ({p.registerNo})
          </label>)}
        </div>
        <Button type="submit" disabled={!studentIds.length || submit.isPending}>Submit OD ({studentIds.length})</Button>
        {submit.error && <ErrorNote error={submit.error} />}
        {submit.isSuccess && <p role="status">Submitted for Director review.</p>}
      </form>)}
    <h2 className="text-2xl">Team submissions</h2>
    {history.isLoading && <Loading />}
    {history.error && <ErrorNote error={history.error} />}
    {history.data?.length === 0 && <p>No team submissions yet.</p>}
    {[...batches].map(([id, rows]) => <details key={id} className="rounded-xl border border-line bg-white p-4 text-sm">
      <summary className="cursor-pointer font-semibold">{fmtRange(rows[0].fromDate, rows[0].toDate)} · {rows.length} players · {rows.filter(r => r.status === 'APPROVED').length} approved</summary>
      {rows.map(r => <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3" key={r.referenceNo}>
        <span>{r.student.user.fullName} ({r.student.registerNo})</span>
        <span className="text-muted">{r.referenceNo}</span><strong>{STATUS_LABEL[r.status]}</strong>
      </div>)}
    </details>)}
  </div>;
}
