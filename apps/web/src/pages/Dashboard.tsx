import { AdminSummary } from './Administration';
import { useAppearance } from '../components/Appearance';
import { Welcome, Snapshot, PendingTable } from '../components/ModernDashboard';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Empty, Loading, PageHeader, StatusBadge } from '../components/ui';
import { api } from '../lib/api';
import { TodaysGym } from './GymHome';
import { TYPE_LABEL, fmtDate, fmtSessionWhen } from '../lib/format';
import type { ApplicationSummary, Paged, SessionSummary } from '../lib/types';

const list = (query: Record<string, string | number>) => api<Paged<ApplicationSummary>>('/applications', { query });
function Recent({ title, query, student }: { title: string; query: Record<string, string | number>; student?: boolean }) {
  const q = useQuery({ queryKey: ['recent', title, query], queryFn: () => list(query) });
  if (student && query.status && !q.data?.items.length && !q.error) return null;
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-xl">{title}</h2>
      {q.isLoading ? <Loading /> : !q.data?.items.length ? (
        <Empty title="Nothing here yet" />
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {q.data.items.map((a) => (
            <li key={a.id}>
              <Link to={`/applications/${a.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-pitch-soft">
                <span>
                  <span className="block font-semibold">{a.subject}</span>
                  <span className="text-sm text-muted">
                    {student ? TYPE_LABEL[a.type] : `${a.student.user.fullName}, ${TYPE_LABEL[a.type]}`}, submitted {fmtDate(a.submittedAt)}
                  </span>
                </span>
                <StatusBadge status={a.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Sessions({ title, query, empty, link }: { title: string; query: Record<string, string | number>; empty: string; link: string }) {
  const q = useQuery({ queryKey: ['sessions', 'dashboard', title], queryFn: () => api<Paged<SessionSummary>>('/sessions', { query }) });
  return (
    <section className="mb-8">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-xl">{title}</h2>
        <Link to={link} className="text-sm font-semibold text-pitch">See all</Link>
      </div>
      {q.isLoading ? <Loading /> : !q.data?.items.length ? <p className="text-sm text-muted">{empty}</p> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {q.data.items.map((s) => (
            <li key={s.id}>
              <Link to={`/sessions/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-pitch-soft">
                <span>
                  <span className="block font-semibold">{s.title}</span>
                  <span className="text-sm text-muted">{s.sport.name}, {fmtSessionWhen(s.startsAt, s.endsAt)}</span>
                </span>
                {s.attendanceMarked > 0 && <span className="text-sm font-semibold text-pitch">{s.attendanceMarked} marked</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function dayBounds() {
  const a = new Date(); a.setHours(0, 0, 0, 0);
  const b = new Date(a); b.setDate(b.getDate() + 1);
  return { from: a.toISOString(), to: b.toISOString() };
}

export default function Dashboard() {
  const { user } = useAuth();
  const { modern } = useAppearance();
  const role = user!.role;
  const isDirector = role === 'DIRECTOR';
  const firstName = user!.fullName.split(' ')[0];

  if (role === 'GYM_TRAINER') {
    return (
      <>
        {modern ? <Welcome user={user!}/> : <PageHeader title={`Welcome, ${firstName}`}><Link to="/gym"><Button>Find an athlete</Button></Link></PageHeader>}
        <TodaysGym />
      </>
    );
  }

  return (
    <>
      {modern ? <Welcome user={user!}/> : <PageHeader title={`Welcome, ${firstName}`}>
        {isDirector && <Link to="/applications"><Button>Review applications</Button></Link>}
        {role === 'COACH' && <Link to="/sessions/new"><Button>New session</Button></Link>}
        {role === 'ADMIN' && <Link to="/admin/users"><Button>Manage users</Button></Link>}
        {role === 'STUDENT' && <Link to="/applications/new"><Button>New application</Button></Link>}
      </PageHeader>}

      {(isDirector || role === 'HOD') && <Snapshot />}
      {isDirector && <PendingTable />}
      {(role === 'ADMIN' || isDirector) && <AdminSummary home />}

      {role === 'COACH' && (
        <Sessions title="Today’s sessions" query={{ ...dayBounds(), order: 'asc', pageSize: 10 }} empty="No sessions are scheduled for today." link="/sports" />
      )}

      {role === 'STUDENT' && (
        <>
          <Sessions title="Your next sessions" query={{ from: new Date().toISOString(), order: 'asc', pageSize: 3 }} empty="No sessions are scheduled yet." link="/my-sports" />
          <Recent title="Needs your attention" query={{ status: 'MEETING_REQUESTED', pageSize: 5 }} student />
          <Recent title="Recent applications" query={{ pageSize: 5 }} student />
        </>
      )}

      {(role === 'HOD' || role === 'COACH') && (
        <Recent title="Recent applications from your students" query={{ pageSize: 5 }} />
      )}
    </>
  );
}
