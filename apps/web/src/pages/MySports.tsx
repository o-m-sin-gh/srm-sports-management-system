import { useQuery } from '@tanstack/react-query';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { MedalBadge } from '../components/medals';
import { AttendanceBadge, CompetitionStatusBadge, Empty, ErrorNote, Loading, PageHeader, cx } from '../components/ui';
import { api } from '../lib/api';
import { ENROLLMENT_LABEL, LEVEL_LABEL, SESSION_TYPE_LABEL, fmtDate, fmtRange, fmtSessionWhen } from '../lib/format';
import type { MyCompetitions, MySportsProfile } from '../lib/types';

export default function MySports() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['my-sports'], queryFn: () => api<MySportsProfile>('/me/sports') });
  const comps = useQuery({ queryKey: ['my-competitions'], queryFn: () => api<MyCompetitions>('/me/competitions') });

  if (user!.role !== 'STUDENT') return <Navigate to="/sports" replace />;
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorNote error={q.error} />;
  const { profile, enrollments, upcoming, recent } = q.data;

  return (
    <>
      <PageHeader title="My sports" />
      <p className="-mt-3 mb-8 text-sm text-muted">{profile.fullName}, {profile.registerNo}, {profile.program} {profile.department}, year {profile.yearOfStudy}</p>

      {enrollments.length === 0 ? (
        <Empty title="You aren’t enrolled in any sport yet">Speak to a coach or the Department of Sports to be added to a team.</Empty>
      ) : (
        <div className="divide-y divide-line rounded-lg border border-line bg-white">
          {enrollments.map((e) => {
            const a = e.attendance;
            return (
              <section key={e.id} className="grid gap-4 px-5 py-5 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <h2 className="text-2xl">{e.sport.name}</h2>
                  <p className="mt-1 text-sm text-muted">
                    {[e.sport.category, e.position, e.academicYear.label, e.status !== 'ACTIVE' && ENROLLMENT_LABEL[e.status], `Joined ${fmtDate(e.enrolledAt)}`].filter(Boolean).join(', ')}
                  </p>
                  {e.coaches.length > 0 && <p className="text-sm text-muted">Coach: {e.coaches.join(', ')}</p>}
                </div>
                <div className="sm:text-right">
                  {a.percentage === null ? (
                    <p className="text-sm text-muted">No attendance recorded yet</p>
                  ) : (
                    <>
                      <p className={cx('font-display text-5xl font-semibold leading-none', a.percentage < 75 && 'text-brick')}>{a.percentage}%</p>
                      <p className="mt-1 text-sm text-muted">{a.present + a.late} of {a.counted} sessions attended{a.excused ? `, ${a.excused} excused` : ''}</p>
                      {a.percentage < 75 && <p className="mt-1 text-sm font-semibold text-brick">Below the 75% mark</p>}
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <div className="mt-10 grid gap-10 md:grid-cols-2">
        <section>
          <h2 className="mb-3 text-xl">Upcoming sessions</h2>
          {upcoming.length === 0 ? <p className="text-sm text-muted">No sessions are scheduled.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {upcoming.map((s) => (
                <li key={s.id}>
                  <Link to={`/sessions/${s.id}`} className="block px-4 py-3 hover:bg-pitch-soft">
                    <span className="block font-semibold">{s.title}</span>
                    <span className="text-sm text-muted">{s.sport.name}, {SESSION_TYPE_LABEL[s.type]}</span>
                    <span className="block text-sm text-muted">{fmtSessionWhen(s.startsAt, s.endsAt)}{s.venue ? `, ${s.venue}` : ''}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2 className="mb-3 text-xl">Recent attendance</h2>
          {recent.length === 0 ? <p className="text-sm text-muted">Nothing has been recorded yet.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {recent.map((r) => (
                <li key={r.session.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <Link to={`/sessions/${r.session.id}`} className="min-w-0 hover:underline">
                    <span className="block truncate font-semibold">{r.session.title}</span>
                    <span className="text-sm text-muted">{r.session.sportName}, {fmtDate(r.session.startsAt)}</span>
                    {r.remarks && <span className="block text-sm">{r.remarks}</span>}
                  </Link>
                  <AttendanceBadge status={r.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {comps.data && (comps.data.entries.length > 0 || comps.data.achievements.length > 0) && (
        <section className="mt-10">
          <h2 className="mb-3 text-xl">Competitions and achievements</h2>
          {comps.data.achievements.length > 0 && (
            <ul className="mb-6 divide-y divide-line rounded-lg border border-line bg-white">
              {comps.data.achievements.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3"><span className="font-semibold">{a.title}</span><span className="text-sm text-muted">{fmtDate(a.achievedOn)}</span></li>
              ))}
            </ul>
          )}
          <ul className="divide-y divide-line rounded-lg border border-line bg-white">
            {comps.data.entries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span>
                  <span className="block font-semibold">{e.competition.name}</span>
                  <span className="text-sm text-muted">{[e.competition.sport.name, LEVEL_LABEL[e.competition.level], fmtRange(e.competition.startDate, e.competition.endDate), e.eventName, e.teamName].filter(Boolean).join(', ')}</span>
                </span>
                <span className="text-right text-sm">
                  {e.result?.status === 'VERIFIED' ? (
                    <><MedalBadge medal={e.result.medal} />{e.result.rank && <span className="block text-muted">Rank {e.result.rank}{e.result.score ? `, ${e.result.score}` : ''}</span>}</>
                  ) : e.result?.status === 'PENDING' ? <span className="text-muted">Result awaiting verification</span> : <CompetitionStatusBadge status={e.competition.status} />}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
