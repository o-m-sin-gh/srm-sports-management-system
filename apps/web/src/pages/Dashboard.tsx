import { useAppearance } from '../components/Appearance';
import { Welcome, Snapshot, PendingTable } from '../components/ModernDashboard';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Empty, Loading, PageHeader, StatusBadge } from '../components/ui';
import { api } from '../lib/api';
import { TodaysGym } from './GymHome';
import Overview from './Overview';
import { TYPE_LABEL, fmtDate, fmtSessionWhen } from '../lib/format';
import type { ApplicationStatus, ApplicationSummary, Paged, SessionSummary } from '../lib/types';

const list = (query: Record<string, string | number>) => api<Paged<ApplicationSummary>>('/applications', { query });
const useCount = (status: ApplicationStatus, enabled: boolean) =>
  useQuery({ queryKey: ['count', status], queryFn: () => list({ status, pageSize: 1 }).then((r) => r.total), enabled });

function Scoreboard({ cells }: { cells: { label: string; value: number | undefined; to: string }[] }) {
  return (
    <dl className="mb-8 grid grid-cols-2 divide-line overflow-hidden rounded-lg border border-line bg-white md:grid-cols-4 md:divide-x">
      {cells.map((c) => (
        <Link key={c.label} to={c.to} className="block border-b border-line px-5 py-4 hover:bg-pitch-soft md:border-b-0">
          <dd className="font-display text-5xl font-semibold leading-none">{c.value ?? '–'}</dd>
          <dt className="mt-2 text-sm text-muted">{c.label}</dt>
        </Link>
      ))}
    </dl>
  );
}

function Recent({ title, query, student }: { title: string; query: Record<string, string | number>; student?: boolean }) {
  const q = useQuery({ queryKey: ['recent', title, query], queryFn: () => list(query) });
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
  const submitted = useCount('SUBMITTED', isDirector);
  const review = useCount('UNDER_REVIEW', isDirector);
  const meeting = useCount('MEETING_REQUESTED', isDirector);
  const approved = useCount('APPROVED', isDirector);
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
      {modern ? <Welcome user={user!} pending={submitted.data}/> : <PageHeader title={`Welcome, ${firstName}`}>
        {role === 'STUDENT' && <Link to="/applications/new"><Button>New application</Button></Link>}
      </PageHeader>}

      {modern && (isDirector || role === 'HOD') && <Snapshot />}
      {modern && isDirector && <PendingTable />}
      {!modern && (isDirector || role === 'HOD') && <Overview />}

      {isDirector && (
        <>
          <h2 className="mb-3 text-xl">Applications</h2>
          <Scoreboard
            cells={[
              { label: 'New', value: submitted.data, to: '/applications?status=SUBMITTED' },
              { label: 'Under review', value: review.data, to: '/applications?status=UNDER_REVIEW' },
              { label: 'Meetings requested', value: meeting.data, to: '/applications?status=MEETING_REQUESTED' },
              { label: 'Approved', value: approved.data, to: '/applications?status=APPROVED' },
            ]}
          />
          {!modern && <Recent title="Waiting for your decision" query={{ status: 'SUBMITTED', pageSize: 5 }} />}
        </>
      )}

      {modern && (isDirector || role === 'HOD') && <details className="panel breakdown" open={!isDirector}>
        <summary>Department overview and attendance details</summary>
        <Overview />
      </details>}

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
