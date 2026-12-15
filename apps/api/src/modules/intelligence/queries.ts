import { z } from 'zod';
import { CompetitionLevel, Medal, Prisma } from '@prisma/client';
import { badRequest } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { visibleSportIds, type U } from '../common/access';

export const filterSchema = z.object({
  academicYearId: z.string().uuid().optional(),
  sportId: z.string().uuid().optional(),
  level: z.nativeEnum(CompetitionLevel).optional(),
  medal: z.nativeEnum(Medal).optional(), // applies to the results list and export only
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().trim().max(100).optional(),
  /** Official figures count only results the Director has verified. */
  verifiedOnly: z.enum(['true', 'false']).default('true'),
});
export type Filters = z.infer<typeof filterSchema>;

const entrySelect = {
  id: true, eventName: true, teamName: true,
  student: { select: { id: true, registerNo: true, user: { select: { fullName: true } } } },
  competition: {
    select: {
      id: true, name: true, level: true, startDate: true,
      sport: { select: { id: true, name: true } }, academicYear: { select: { id: true, label: true } },
    },
  },
  result: { select: { id: true, rank: true, medal: true, score: true, verifiedAt: true } },
} satisfies Prisma.CompetitionEntrySelect;

export type Row = Prisma.CompetitionEntryGetPayload<{ select: typeof entrySelect }>;

/** Aggregation happens in memory; past this size the filters must be narrowed (or this moved to SQL). */
const HARD_CAP = 20_000;

export async function loadRows(user: U, f: Filters) {
  const ids = await visibleSportIds(user); // null = every sport
  const compWhere: Prisma.CompetitionWhereInput = {
    AND: [
      { status: { not: 'CANCELLED' } },
      ids ? { sportId: { in: ids } } : {},
      f.sportId ? { sportId: f.sportId } : {},
      f.level ? { level: f.level } : {},
      f.academicYearId ? { academicYearId: f.academicYearId } : {},
      f.from || f.to ? { startDate: { gte: f.from, lte: f.to } } : {},
    ],
  };
  const rows = await prisma.competitionEntry.findMany({
    where: {
      competition: compWhere,
      ...(f.q ? { student: { OR: [{ registerNo: { contains: f.q, mode: 'insensitive' } }, { user: { fullName: { contains: f.q, mode: 'insensitive' } } }] } } : {}),
    },
    take: HARD_CAP + 1,
    select: entrySelect,
  });
  if (rows.length > HARD_CAP) throw badRequest('Too many records for these filters. Narrow the academic year, sport or dates.');
  const competitions = f.q ? new Set(rows.map((r) => r.competition.id)).size : await prisma.competition.count({ where: compWhere });
  return { rows, competitions };
}

/** A row counts toward official figures when it has a result and (unless told otherwise) that result is verified. */
export const isCounted = (r: Row, verifiedOnly: boolean) => !!r.result && (!verifiedOnly || !!r.result.verifiedAt);

export interface Counts { gold: number; silver: number; bronze: number; total: number }
const zero = (): Counts => ({ gold: 0, silver: 0, bronze: 0, total: 0 });
export const POINTS = { gold: 3, silver: 2, bronze: 1 } as const;

function bump(c: Counts, m: Medal) {
  if (m === 'GOLD') c.gold++; else if (m === 'SILVER') c.silver++; else if (m === 'BRONZE') c.bronze++; else return;
  c.total++;
}

/**
 * Institutional medal tally. A team medal counts once for the institution, however many
 * team members are on the roster; individual medals count once per athlete entry.
 */
export class MedalTally {
  counts = zero();
  private seen = new Set<string>();
  add(r: Row) {
    const m = r.result?.medal;
    if (!m || m === 'NONE') return;
    const key = r.teamName ? `${r.competition.id}|${r.eventName}|${r.teamName}` : r.id;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    bump(this.counts, m);
  }
}

/** Per-athlete tally: team members each get credit for their own medal. */
export function athleteCounts() {
  const c = zero();
  return { counts: c, add: (m: Medal) => bump(c, m) };
}

export const medalRows = (rows: Row[], f: Filters) =>
  rows
    .filter((r) => isCounted(r, f.verifiedOnly === 'true') && (!f.medal || r.result!.medal === f.medal))
    .sort((a, b) => b.competition.startDate.getTime() - a.competition.startDate.getTime() || a.student.user.fullName.localeCompare(b.student.user.fullName));

export const flat = (r: Row) => ({
  id: r.id,
  competition: { id: r.competition.id, name: r.competition.name, level: r.competition.level, date: r.competition.startDate },
  sport: r.competition.sport.name,
  academicYear: r.competition.academicYear.label,
  athlete: { id: r.student.id, name: r.student.user.fullName, registerNo: r.student.registerNo },
  eventName: r.eventName, teamName: r.teamName,
  rank: r.result!.rank, medal: r.result!.medal, score: r.result!.score, verified: !!r.result!.verifiedAt,
});

export { csvCell } from '../../lib/csv';
