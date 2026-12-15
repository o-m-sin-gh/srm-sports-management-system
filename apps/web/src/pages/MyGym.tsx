import { useQuery } from '@tanstack/react-query';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { PlanCard, SessionList } from '../components/GymLists';
import { ProgressPanel } from '../components/ProgressPanel';
import { Empty, ErrorNote, Loading, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import type { AthleteGymView } from '../lib/types';

export default function MyGym() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['gym', 'me'], queryFn: () => api<AthleteGymView>('/me/gym') });
  if (user!.role !== 'STUDENT') return <Navigate to="/gym" replace />;
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorNote error={q.error} />;
  const { plans, upcoming, recent, progress } = q.data;
  const active = plans.filter((p) => p.active);
  const other = plans.filter((p) => !p.active);

  return (
    <>
      <PageHeader title="My gym" />
      {plans.length === 0 && upcoming.length === 0 && recent.length === 0 ? (
        <Empty title="Nothing here yet">Your gym trainer will set up a plan and schedule sessions. They will show up here.</Empty>
      ) : (
        <>
          <section className="mb-10">
            <h2 className="mb-3 text-xl">Current plan</h2>
            {active.length === 0 ? <p className="text-sm text-muted">You don’t have an active plan right now.</p> : <div className="space-y-5">{active.map((p) => <PlanCard key={p.id} plan={p} />)}</div>}
          </section>

          <div className="mb-10 grid gap-10 md:grid-cols-2">
            <section><h2 className="mb-3 text-xl">Upcoming sessions</h2><SessionList items={upcoming} empty="No sessions are scheduled." /></section>
            <section><h2 className="mb-3 text-xl">Recent sessions</h2><SessionList items={recent.slice(0, 8)} empty="No sessions yet." /></section>
          </div>

          <section className="mb-10">
            <h2 className="mb-3 text-xl">Your progress</h2>
            <ProgressPanel progress={progress} />
          </section>

          {other.length > 0 && (
            <details className="mb-6">
              <summary className="cursor-pointer text-sm font-semibold text-pitch">Past and upcoming plans ({other.length})</summary>
              <div className="mt-4 space-y-5">{other.map((p) => <PlanCard key={p.id} plan={p} />)}</div>
            </details>
          )}
          <p className="text-sm text-muted">Questions about a plan? Talk to your gym trainer. <Link to="/notifications" className="font-semibold text-pitch">Notifications</Link></p>
        </>
      )}
    </>
  );
}
