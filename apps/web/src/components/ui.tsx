import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ATTENDANCE_LABEL, COMP_STATUS_LABEL, STATUS_LABEL } from '../lib/format';
import type { ApplicationStatus, AttendanceStatus, CompetitionStatus } from '../lib/types';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

const BTN = {
  primary: 'bg-pitch text-white hover:bg-pitch-dark disabled:bg-pitch/50',
  secondary: 'border border-line bg-white text-ink hover:bg-pitch-soft disabled:text-muted',
  danger: 'bg-brick text-white hover:bg-[#98362A] disabled:bg-brick/50',
  ghost: 'text-pitch hover:bg-pitch-soft',
} as const;

export function Button({ variant = 'primary', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BTN }) {
  return (
    <button
      {...p}
      className={cx('inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed', BTN[variant], className)}
    />
  );
}

export const inputCls =
  'w-full rounded-md border border-line bg-white px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:border-pitch';

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-xs font-medium text-brick">{error}</span>}
    </label>
  );
}

const BADGE: Record<ApplicationStatus, string> = {
  SUBMITTED: 'bg-[#ECEFEA] text-ink',
  UNDER_REVIEW: 'bg-tide-soft text-tide',
  APPROVED: 'bg-emerald-50 text-emerald-800',
  DECLINED: 'bg-brick-soft text-brick',
  MEETING_REQUESTED: 'bg-whistle-soft text-whistle-ink',
  CUSTOM_RESPONSE: 'bg-[#DDEFF0] text-[#17606A]',
  WITHDRAWN: 'bg-[#ECEFEA] text-muted',
};

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return <span className={cx('inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold', BADGE[status])}>{STATUS_LABEL[status]}</span>;
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl">{title}</h1>
      {children}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-white px-6 py-12 text-center">
      <p className="font-display text-xl font-semibold">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

export const Loading = () => <p className="py-10 text-center text-sm text-muted" role="status">Loading…</p>;

export const ErrorNote = ({ error }: { error: unknown }) => (
  <p role="alert" className="rounded-md bg-brick-soft px-4 py-3 text-sm text-brick">
    {error instanceof Error ? error.message : 'Something went wrong. Reload the page and try again.'}
  </p>
);

export const ATT_TONE: Record<AttendanceStatus, string> = {
  PRESENT: 'bg-emerald-50 text-emerald-800',
  LATE: 'bg-whistle-soft text-whistle-ink',
  ABSENT: 'bg-brick-soft text-brick',
  EXCUSED: 'bg-tide-soft text-tide',
};

export function AttendanceBadge({ status }: { status: AttendanceStatus | null }) {
  if (!status) return <span className="inline-block rounded bg-[#ECEFEA] px-2 py-0.5 text-xs font-semibold text-muted">Not marked</span>;
  return <span className={cx('inline-block rounded px-2 py-0.5 text-xs font-semibold', ATT_TONE[status])}>{ATTENDANCE_LABEL[status]}</span>;
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: string }[] }) {
  return (
    <div role="tablist" className="mb-6 flex flex-wrap gap-x-6 gap-y-3 border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx('-mb-px border-b-2 pb-2 text-sm font-semibold', value === t.id ? 'border-pitch text-pitch' : 'border-transparent text-muted hover:text-ink')}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

const COMP_TONE: Record<CompetitionStatus, string> = {
  PLANNED: 'bg-[#ECEFEA] text-ink',
  REGISTRATION_OPEN: 'bg-tide-soft text-tide',
  ONGOING: 'bg-whistle-soft text-whistle-ink',
  COMPLETED: 'bg-emerald-50 text-emerald-800',
  CANCELLED: 'bg-brick-soft text-brick',
};
export function CompetitionStatusBadge({ status }: { status: CompetitionStatus }) {
  return <span className={cx('inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold', COMP_TONE[status])}>{COMP_STATUS_LABEL[status]}</span>;
}
