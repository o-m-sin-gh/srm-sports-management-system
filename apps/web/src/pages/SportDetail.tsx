import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Empty, ErrorNote, Field, Loading, Tabs, cx, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { ENROLLMENT_LABEL, SESSION_TYPE_LABEL, fmtSessionWhen } from '../lib/format';
import type { EnrollmentStatus, Paged, RosterEnrollment, SessionSummary, SportDetail as Sport } from '../lib/types';

type Tab = 'sessions' | 'athletes' | 'coaches';

function SessionsTab({ sport }: { sport: Sport }) {
  const canSchedule = useAuth().user?.role !== 'ADMIN' && sport.canManage;
  const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming');
  const q = useQuery({
    queryKey: ['sessions', { sportId: sport.id, when }],
    queryFn: () => {
      const now = new Date().toISOString();
      return api<Paged<SessionSummary>>('/sessions', {
        query: { sportId: sport.id, pageSize: 30, order: when === 'upcoming' ? 'asc' : 'desc', ...(when === 'upcoming' ? { from: now } : { to: now }) },
      });
    },
  });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex overflow-hidden rounded-md border border-line bg-white text-sm font-semibold">
          {(['upcoming', 'past'] as const).map((w) => (
            <button key={w} onClick={() => setWhen(w)} aria-pressed={when === w} className={cx('px-4 py-1.5', when === w ? 'bg-pitch text-white' : 'text-muted hover:bg-pitch-soft')}>
              {w === 'upcoming' ? 'Upcoming' : 'Past'}
            </button>
          ))}
        </div>
        {canSchedule && sport.isActive && <Link to={`/sessions/new?sportId=${sport.id}`}><Button>Schedule session</Button></Link>}
      </div>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorNote error={q.error} /> : !q.data?.items.length ? (
        <Empty title={when === 'upcoming' ? 'No upcoming sessions' : 'No past sessions'}>{when === 'upcoming' && canSchedule ? 'Schedule a session to start taking attendance.' : undefined}</Empty>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {q.data.items.map((s) => (
            <li key={s.id}>
              <Link to={`/sessions/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-pitch-soft">
                <span>
                  <span className="block font-semibold">{s.title}</span>
                  <span className="text-sm text-muted">{fmtSessionWhen(s.startsAt, s.endsAt)}{s.venue ? `, ${s.venue}` : ''}</span>
                </span>
                <span className="text-right text-sm">
                  <span className="block text-muted">{SESSION_TYPE_LABEL[s.type]}</span>
                  <span className={s.attendanceMarked ? 'font-semibold text-pitch' : 'text-muted'}>{s.attendanceMarked ? `${s.attendanceMarked} marked` : 'Attendance not taken'}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function AthletesTab({ sport }: { sport: Sport }) {
  const qc = useQueryClient();
  const [registerNo, setRegisterNo] = useState('');
  const [position, setPosition] = useState('');
  const q = useQuery({ queryKey: ['sport-roster', sport.id], queryFn: () => api<{ academicYear: { label: string }; items: RosterEnrollment[] }>(`/sports/${sport.id}/enrollments`) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['sport-roster', sport.id] }); void qc.invalidateQueries({ queryKey: ['sports'] }); };

  const add = useMutation({
    mutationFn: () => api(`/sports/${sport.id}/enrollments`, { body: { registerNo, position: position || undefined } }),
    onSuccess: () => { setRegisterNo(''); setPosition(''); refresh(); },
  });
  const change = useMutation({
    mutationFn: (v: { id: string; status: EnrollmentStatus }) => api(`/enrollments/${v.id}`, { method: 'PATCH', body: { status: v.status } }),
    onSuccess: refresh,
  });

  function submit(e: FormEvent) { e.preventDefault(); add.mutate(); }

  return (
    <>
      {sport.canManage && sport.isActive && (
        <form onSubmit={submit} className="mb-6 grid max-w-3xl gap-4 rounded-lg border border-line bg-white p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Register number"><input className={inputCls} required value={registerNo} onChange={(e) => setRegisterNo(e.target.value)} placeholder="RA2611001010001" /></Field>
          <Field label="Position or role (optional)"><input className={inputCls} maxLength={60} value={position} onChange={(e) => setPosition(e.target.value)} /></Field>
          <Button type="submit" disabled={add.isPending}>{add.isPending ? 'Enrolling…' : 'Enroll athlete'}</Button>
          {add.isError && <div className="sm:col-span-3"><ErrorNote error={add.error} /></div>}
        </form>
      )}
      {change.isError && <div className="mb-4"><ErrorNote error={change.error} /></div>}

      {q.isLoading ? <Loading /> : q.isError ? <ErrorNote error={q.error} /> : !q.data?.items.length ? (
        <Empty title="No athletes enrolled yet">{sport.canManage ? 'Enroll an athlete using their register number.' : undefined}</Empty>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted">
            Academic year {q.data.academicYear.label}. Attendance is present and late sessions out of all counted sessions; excused sessions are left out.
          </p>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-line bg-chalk text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Athlete</th>
                  <th className="px-4 py-3 font-semibold">Position</th>
                  <th className="px-4 py-3 font-semibold">Attendance</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {sport.canManage && <th className="px-4 py-3" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {q.data.items.map((r) => {
                  const a = r.attendance;
                  return (
                    <tr key={r.id} className={r.status === 'ACTIVE' ? '' : 'text-muted'}>
                      <td className="px-4 py-3"><span className="font-semibold text-ink">{r.student.user.fullName}</span><span className="block text-xs">{r.student.registerNo}, {r.student.program}, year {r.student.yearOfStudy}</span></td>
                      <td className="px-4 py-3">{r.position ?? '–'}</td>
                      <td className="px-4 py-3">
                        {a.percentage === null ? '–' : (
                          <span className={cx('font-semibold', a.percentage < 75 ? 'text-brick' : 'text-ink')}>{a.percentage}%</span>
                        )}
                        <span className="block text-xs">{a.present + a.late} of {a.counted} counted{a.excused ? `, ${a.excused} excused` : ''}</span>
                      </td>
                      <td className="px-4 py-3">{ENROLLMENT_LABEL[r.status]}</td>
                      {sport.canManage && (
                        <td className="px-4 py-3 text-right">
                          {r.status === 'ACTIVE' ? (
                            <>
                              <button className="mr-3 font-semibold text-pitch" onClick={() => change.mutate({ id: r.id, status: 'PAUSED' })}>Pause</button>
                              <button className="font-semibold text-brick" onClick={() => window.confirm(`End ${r.student.user.fullName}’s enrollment in ${sport.name}?`) && change.mutate({ id: r.id, status: 'WITHDRAWN' })}>Withdraw</button>
                            </>
                          ) : (
                            <button className="font-semibold text-pitch" onClick={() => change.mutate({ id: r.id, status: 'ACTIVE' })}>Reactivate</button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function CoachesTab({ sport }: { sport: Sport }) {
  const qc = useQueryClient();
  const [staffId, setStaffId] = useState('');
  const staff = useQuery({ queryKey: ['staff', 'COACH'], queryFn: () => api<{ items: { staffId: string; fullName: string; employeeId: string }[] }>('/staff', { query: { role: 'COACH' } }) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['sport', sport.id] }); void qc.invalidateQueries({ queryKey: ['sports'] }); };
  const assign = useMutation({ mutationFn: () => api(`/sports/${sport.id}/coaches`, { body: { staffId } }), onSuccess: () => { setStaffId(''); refresh(); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`/sports/${sport.id}/coaches/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const toggle = useMutation({ mutationFn: () => api(`/sports/${sport.id}`, { method: 'PATCH', body: { isActive: !sport.isActive } }), onSuccess: refresh });
  const available = staff.data?.items.filter((s) => !sport.coaches.some((c) => c.staffId === s.staffId)) ?? [];

  return (
    <div className="max-w-2xl">
      <h2 className="mb-3 text-xl">Assigned coaches</h2>
      {sport.coaches.length === 0 ? <p className="mb-4 text-sm text-muted">No coach is assigned. Without one, nobody can schedule sessions or take attendance for this sport.</p> : (
        <ul className="mb-4 divide-y divide-line rounded-lg border border-line bg-white">
          {sport.coaches.map((c) => (
            <li key={c.staffId} className="flex items-center justify-between px-4 py-3">
              <span className="font-semibold">{c.fullName}</span>
              <button className="text-sm font-semibold text-brick" onClick={() => remove.mutate(c.staffId)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <Field label="Add a coach">
            <select className={inputCls} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
              <option value="">Select a coach</option>
              {available.map((s) => <option key={s.staffId} value={s.staffId}>{s.fullName} ({s.employeeId})</option>)}
            </select>
          </Field>
        </div>
        <Button disabled={!staffId || assign.isPending} onClick={() => assign.mutate()}>Assign coach</Button>
      </div>
      {(assign.isError || remove.isError) && <div className="mt-3"><ErrorNote error={assign.error ?? remove.error} /></div>}

      <h2 className="mb-2 mt-10 text-xl">Sport status</h2>
      <p className="mb-3 text-sm text-muted">{sport.isActive ? 'Inactive sports cannot get new sessions or enrollments. Existing records are kept.' : 'This sport is inactive.'}</p>
      <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate()}>{sport.isActive ? 'Mark as inactive' : 'Mark as active'}</Button>
    </div>
  );
}

export default function SportDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const q = useQuery({ queryKey: ['sport', id], queryFn: () => api<Sport>(`/sports/${id}`) });

  if (user!.role === 'STUDENT') return <Navigate to="/my-sports" replace />;
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <><Link to="/sports" className="text-sm font-semibold text-pitch">Back to sports</Link><div className="mt-4"><ErrorNote error={q.error} /></div></>;

  const sport = q.data;
  const tabs: { id: Tab; label: string }[] = [{ id: 'sessions', label: 'Sessions' }, { id: 'athletes', label: 'Athletes' }, ...(sport.isDirector ? [{ id: 'coaches' as Tab, label: 'Coaches and status' }] : [])];
  const raw = sp.get('tab') as Tab | null;
  const tab: Tab = raw && tabs.some((t) => t.id === raw) ? raw : 'sessions';

  return (
    <>
      <Link to="/sports" className="text-sm font-semibold text-pitch">Back to sports</Link>
      <div className="mb-6 mt-3">
        <h1 className="text-3xl">{sport.name}</h1>
        <p className="mt-1 text-sm text-muted">
          {[sport.category, sport.currentYear?.label, !sport.isActive && 'Inactive', sport.coaches.length ? `Coach: ${sport.coaches.map((c) => c.fullName).join(', ')}` : 'No coach assigned'].filter(Boolean).join(', ')}
        </p>
      </div>
      <Tabs value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} tabs={tabs} />
      {tab === 'sessions' && <SessionsTab sport={sport} />}
      {tab === 'athletes' && <AthletesTab sport={sport} />}
      {tab === 'coaches' && sport.isDirector && <CoachesTab sport={sport} />}
    </>
  );
}
