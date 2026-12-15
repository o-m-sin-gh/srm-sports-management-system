import { cx } from './ui';
import { STATUS_LABEL } from '../lib/format';
import type { ApplicationStatus } from '../lib/types';

/** Three-stop lane: Submitted, Under review, Decision. The runner sits at the current stop. */
export function StatusTrack({ status }: { status: ApplicationStatus }) {
  const at = status === 'SUBMITTED' ? 0 : status === 'UNDER_REVIEW' ? 1 : 2;
  const last = status === 'WITHDRAWN' ? 'Withdrawn' : at === 2 ? STATUS_LABEL[status] : 'Decision';
  const stops = ['Submitted', 'Under review', last];
  const tone =
    status === 'DECLINED' ? 'bg-brick' : status === 'WITHDRAWN' ? 'bg-muted' : status === 'MEETING_REQUESTED' ? 'bg-whistle' : 'bg-pitch';

  return (
    <ol className="relative grid grid-cols-3" aria-label="Application progress">
      <div className="absolute left-[16.7%] right-[16.7%] top-[13px] h-0.5 bg-line" aria-hidden />
      <div className={cx('absolute left-[16.7%] top-[13px] h-0.5', tone)} style={{ width: `${at * 33.3}%` }} aria-hidden />
      {stops.map((s, i) => (
        <li key={s} className="relative flex flex-col items-center gap-2 text-center" aria-current={i === at ? 'step' : undefined}>
          <span
            className={cx(
              'z-10 h-[28px] w-[28px] rounded-full border-2 bg-white',
              i < at && 'border-pitch bg-pitch',
              i === at && cx('ring-4 ring-offset-0', tone === 'bg-brick' ? 'border-brick ring-brick/20' : tone === 'bg-whistle' ? 'border-whistle ring-whistle/30' : tone === 'bg-muted' ? 'border-muted ring-muted/20' : 'border-pitch ring-pitch/20'),
              i > at && 'border-line',
            )}
          />
          <span className={cx('text-sm', i === at ? 'font-semibold' : 'text-muted')}>{s}</span>
        </li>
      ))}
    </ol>
  );
}
