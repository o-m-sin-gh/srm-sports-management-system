import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { AttendanceSheet } from '../components/AttendanceSheet';
import { AttendanceBadge, Button, ErrorNote, Loading } from '../components/ui';
import { api } from '../lib/api';
import { SESSION_TYPE_LABEL, fmtSessionWhen } from '../lib/format';
import type { SessionDetail as Session } from '../lib/types';

export default function SessionDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['session', id], queryFn: () => api<Session>(`/sessions/${id}`) });
  const del = useMutation({
    mutationFn: () => api(`/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['sessions'] }); nav(`/sports/${q.data!.sport.id}?tab=sessions`); },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorNote error={q.error} />;
  const s = q.data;
  const isStudent = user!.role === 'STUDENT';
  const back = isStudent ? '/my-sports' : `/sports/${s.sport.id}?tab=sessions`;

  return (
    <>
      <Link to={back} className="text-sm font-semibold text-pitch">Back to {isStudent ? 'my sports' : s.sport.name}</Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl">{s.title}</h1>
          <p className="mt-1 text-sm text-muted">
            {s.sport.name}, {SESSION_TYPE_LABEL[s.type]}, {fmtSessionWhen(s.startsAt, s.endsAt)}{s.venue ? `, ${s.venue}` : ''}
          </p>
          <p className="text-sm text-muted">Coach: {s.coachName}</p>
        </div>
        {s.canManage && s.attendanceMarked === 0 && (
          <Button variant="secondary" disabled={del.isPending} onClick={() => window.confirm('Delete this session? Athletes will no longer see it.') && del.mutate()}>Delete session</Button>
        )}
      </div>
      {del.isError && <div className="mb-4"><ErrorNote error={del.error} /></div>}

      {s.plan && (
        <section className="mb-8">
          <h2 className="mb-2 text-xl">Plan</h2>
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{s.plan}</p>
        </section>
      )}

      {isStudent ? (
        <section>
          <h2 className="mb-2 text-xl">Your attendance</h2>
          <AttendanceBadge status={s.myAttendance} />
          {!s.myAttendance && <p className="mt-2 text-sm text-muted">Your coach hasn’t recorded attendance for this session yet.</p>}
        </section>
      ) : (
        <section>
          <h2 className="mb-3 text-xl">Attendance</h2>
          <AttendanceSheet sessionId={s.id} />
        </section>
      )}
    </>
  );
}
