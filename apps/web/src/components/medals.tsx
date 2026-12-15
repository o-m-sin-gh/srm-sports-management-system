import { MEDAL_LABEL } from '../lib/format';
import type { Medal, MedalCounts } from '../lib/types';
import { cx } from './ui';

const DOT: Record<Exclude<Medal, 'NONE'>, string> = { GOLD: 'bg-medal-gold', SILVER: 'bg-medal-silver', BRONZE: 'bg-medal-bronze' };

export function MedalBadge({ medal }: { medal: Medal }) {
  if (medal === 'NONE') return <span className="text-muted">None</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
      <span className={cx('h-2.5 w-2.5 rounded-full', DOT[medal])} aria-hidden />
      {MEDAL_LABEL[medal]}
    </span>
  );
}

/** Stacked gold/silver/bronze bar, scaled against the largest total in its table. Counts are always shown as text too. */
export function MedalBar({ counts, max }: { counts: MedalCounts; max: number }) {
  if (!counts.total || !max) return null;
  const w = (n: number) => `${(n / max) * 100}%`;
  return (
    <div className="mt-1.5 flex h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-line" aria-hidden>
      <span className="bg-medal-gold" style={{ width: w(counts.gold) }} />
      <span className="bg-medal-silver" style={{ width: w(counts.silver) }} />
      <span className="bg-medal-bronze" style={{ width: w(counts.bronze) }} />
    </div>
  );
}

export function MedalCells({ c }: { c: MedalCounts }) {
  return (
    <>
      <td className="px-3 py-3 text-right tabular-nums">{c.gold}</td>
      <td className="px-3 py-3 text-right tabular-nums">{c.silver}</td>
      <td className="px-3 py-3 text-right tabular-nums">{c.bronze}</td>
      <td className="px-3 py-3 text-right font-semibold tabular-nums">{c.total}</td>
    </>
  );
}

export function MedalHeads() {
  return (
    <>
      {(['Gold', 'Silver', 'Bronze'] as const).map((m) => (
        <th key={m} className="px-3 py-3 text-right font-semibold">
          <span className="inline-flex items-center gap-1.5"><span className={cx('h-2 w-2 rounded-full', DOT[m.toUpperCase() as 'GOLD'])} aria-hidden />{m}</span>
        </th>
      ))}
      <th className="px-3 py-3 text-right font-semibold">Total</th>
    </>
  );
}
