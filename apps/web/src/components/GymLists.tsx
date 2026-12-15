import { Link } from 'react-router-dom';
import { DAY_LABEL, fmtDate, fmtDateTime, fmtTarget } from '../lib/format';
import type { GymPlan, GymSessionLite } from '../lib/types';
import { cx } from './ui';

export function PlanCard({ plan, editHref }: { plan: GymPlan; editHref?: string }) {
  return (
    <section className="rounded-lg border border-line bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h3 className="text-xl">{plan.title}</h3>
          <p className="text-sm text-muted">{fmtDate(plan.startDate)}{plan.endDate ? ` to ${fmtDate(plan.endDate)}` : ', open-ended'}, set by {plan.trainerName}</p>
          {plan.goal && <p className="mt-1 text-sm">{plan.goal}</p>}
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className={cx('rounded px-2 py-0.5 text-xs font-semibold', plan.active ? 'bg-pitch-soft text-pitch' : 'bg-[#ECEFEA] text-muted')}>{plan.active ? 'Active' : plan.endDate && new Date(plan.endDate) < new Date() ? 'Ended' : 'Upcoming'}</span>
          {editHref && <Link to={editHref} className="font-semibold text-pitch">Edit plan</Link>}
        </div>
      </div>
      <ul className="divide-y divide-line">
        {plan.items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3 text-sm">
            <span><span className="font-semibold">{i.exercise.name}</span>{i.dayOfWeek !== null && <span className="ml-2 text-muted">{DAY_LABEL[i.dayOfWeek]}</span>}</span>
            <span className="text-muted">{fmtTarget(i)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SessionList({ items, empty, base = '/gym/sessions' }: { items: GymSessionLite[]; empty: string; base?: string }) {
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-white">
      {items.map((s) => {
        const done = !!s.completedAt;
        return (
          <li key={s.id}>
            <Link to={`${base}/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-pitch-soft">
              <span><span className="block font-semibold">{fmtDateTime(s.scheduledAt)}</span><span className="text-sm text-muted">{s.plan?.title ?? 'No plan linked'}{s.durationMin ? `, ${s.durationMin} min` : ''}</span></span>
              <span className={cx('text-sm font-semibold', done ? 'text-pitch' : new Date(s.scheduledAt) < new Date() ? 'text-whistle-ink' : 'text-muted')}>
                {done ? `Completed, ${s.setCount} sets` : new Date(s.scheduledAt) < new Date() ? 'Not completed' : 'Scheduled'}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
