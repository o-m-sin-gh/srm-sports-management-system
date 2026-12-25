import { CompetitionLevel, type AcademicYear } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { badRequest, forbidden } from '../../lib/errors';
import { visibleSportIds, staffOf, type U } from '../common/access';
import { athleteScope } from '../gym/access';
import { EXPORT_CAP } from './data';
import type { ReportDef, Cell } from './render';

const date = z.string().date();
export const analyticsFilters = z.object({
  year: z.string().optional(),
  half: z.enum(['1', '2']).optional(),
  from: date.optional(),
  to: date.optional(),
  department: z.string().optional(),
  gender: z.string().optional(),
  sport: z.string().optional(),
  coach: z.string().optional(),
  student: z.string().optional(),
  level: z.nativeEnum(CompetitionLevel).optional(),
});
type Filters = z.infer<typeof analyticsFilters>;
const day = (d: Date) => new Date(+d + 19800000).toISOString().slice(0, 10);
const unique = (items: string[]) => [...new Set(items.filter(Boolean))].sort();
const pct = (a: number, n: number) => (n ? Math.round((a * 100) / n) : null);
const report = (title: string, headers: string[], values: Cell[][]): ReportDef => ({
  title,
  subtitle: [],
  columns: headers.map((header, i) => ({ header, key: String(i) })),
  rows: values.map((row) => Object.fromEntries(row.map((v, i) => [String(i), v]))),
});
function period(y: AcademicYear, q: Filters) {
  const start = day(y.startDate),
    end = day(y.endDate);
  const mid = new Date(start);
  mid.setUTCMonth(mid.getUTCMonth() + 6);
  const from = q.from ?? (q.half === '2' ? day(mid) : start);
  const to = q.to ?? (q.half === '1' ? day(new Date(+mid - 86400000)) : end);
  if (from < start || to > end || from > to) throw badRequest('Select dates within ' + y.label);
  return {
    from,
    to,
    range: {
      gte: new Date(from + 'T00:00:00+05:30'),
      lt: new Date(+new Date(to + 'T00:00:00+05:30') + 86400000),
    },
  };
}

export async function analytics(u: U, q: Filters) {
  const years = await prisma.academicYear.findMany({ orderBy: { startDate: 'desc' } });
  const year = q.year ? years.find((y) => y.id === q.year) : (years.find((y) => y.isCurrent) ?? years[0]);
  if (!year) throw badRequest('Select a configured academic year.');
  const previous = years.find((y) => y.endDate < year.startDate);
  const own = u.role === 'STUDENT',
    gym = u.role === 'GYM_TRAINER',
    wide = ['ADMIN', 'DIRECTOR'].includes(u.role);
  const od = own || wide;
  const department = u.role === 'HOD' ? (await staffOf(u.id))?.department : null;
  const allowed = own || gym ? null : await visibleSportIds(u);
  const sports = await prisma.sport.findMany({
    where: allowed ? { id: { in: allowed } } : {},
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  const assignments =
    own || gym
      ? []
      : await prisma.coachAssignment.findMany({
          where: { sportId: { in: sports.map((s) => s.id) } },
          select: {
            coachId: true,
            sportId: true,
            coach: { select: { user: { select: { fullName: true } } } },
          },
        });
  const selected = sports.filter(
    (s) =>
      (!q.sport || q.sport === s.id) &&
      (!q.coach || assignments.some((a) => a.coachId === q.coach && a.sportId === s.id)),
  );
  if ((q.sport || q.coach) && !selected.length) throw forbidden();
  const sportId = { in: selected.map((s) => s.id) };
  const scope = own ? { userId: u.id } : gym ? await athleteScope(u) : department ? { department } : {};
  const people = await prisma.studentProfile.findMany({
    where: {
      ...scope,
      ...(own
        ? {}
        : { enrollments: { some: { academicYearId: year.id, sportId: { in: sports.map((s) => s.id) } } } }),
    },
    select: {
      id: true,
      registerNo: true,
      department: true,
      gender: true,
      user: { select: { fullName: true } },
    },
    orderBy: { registerNo: 'asc' },
  });
  const matches = (p: (typeof people)[number]) =>
    (!q.student || p.id === q.student) &&
    (!q.gender || p.gender === q.gender) &&
    (!q.department || p.department === q.department);
  const options = {
    years: years.map((y) => ({ id: y.id, name: y.label })),
    sports,
    departments: unique(people.map((p) => p.department)),
    genders: unique(people.map((p) => p.gender ?? '')),
    levels: Object.values(CompetitionLevel),
    coaches: [
      ...new Map(
        assignments.map((a) => [a.coachId, { id: a.coachId, name: a.coach.user.fullName }]),
      ).values(),
    ],
    students: own ? [] : people.map((p) => ({ id: p.id, name: p.user.fullName + ' · ' + p.registerNo })),
  };
  async function collect(y: AcademicYear, filter: Filters) {
    const { from, to, range } = period(y, filter);
    const roster = await prisma.sportEnrollment.findMany({
      where: {
        academicYearId: y.id,
        sportId,
        student: { AND: [scope, { department: q.department, gender: q.gender, id: q.student }] },
      },
      select: {
        studentId: true,
        status: true,
        sportId: true,
        student: {
          select: { registerNo: true, department: true, user: { select: { fullName: true, status: true } } },
        },
      },
    });
    const athletes = new Map(roster.map((r) => [r.studentId, r.student]));
    const ids = [...athletes.keys()];
    if (own && !q.sport && !ids.length) ids.push(...people.filter(matches).map((p) => p.id));
    const studentId = { in: ids };
    const active = new Set(
      roster
        .filter((r) => r.status === 'ACTIVE' && r.student.user.status === 'ACTIVE')
        .map((r) => r.studentId),
    );
    const competition = {
      academicYearId: y.id,
      sportId,
      level: q.level,
      startDate: range,
      status: { not: 'CANCELLED' as const },
    };
    const [attendance, entries, applications, workouts, awards, events, sessions] = await Promise.all([
      gym
        ? []
        : prisma.attendanceRecord.findMany({
            where: { studentId, session: { sportId, startsAt: range, coachId: q.coach } },
            select: {
              studentId: true,
              status: true,
              session: {
                select: {
                  id: true,
                  startsAt: true,
                  sportId: true,
                  coach: { select: { user: { select: { fullName: true } } } },
                },
              },
            },
            take: 100001,
            orderBy: { session: { startsAt: 'asc' } },
          }),
      gym
        ? []
        : prisma.competitionEntry.findMany({
            where: { studentId, competition },
            select: {
              studentId: true,
              id: true,
              eventName: true,
              teamName: true,
              competitionId: true,
              competition: { select: { name: true, level: true, sportId: true, startDate: true } },
              result: { select: { medal: true, rank: true, verifiedAt: true } },
            },
            take: EXPORT_CAP + 1,
          }),
      od
        ? prisma.application.findMany({
            where: { studentId, type: 'ON_DUTY', submittedAt: range },
            select: { studentId: true, status: true, submittedAt: true, referenceNo: true },
            take: EXPORT_CAP + 1,
          })
        : [],
      gym || wide || own
        ? prisma.gymSession.findMany({
            where: { studentId, scheduledAt: range },
            select: { studentId: true, scheduledAt: true, completedAt: true, durationMin: true },
            take: EXPORT_CAP + 1,
          })
        : [],
      own || wide
        ? prisma.achievement.findMany({
            where: { studentId, achievedOn: range },
            select: { studentId: true, title: true, achievedOn: true },
            take: EXPORT_CAP + 1,
          })
        : [],
      gym
        ? []
        : prisma.competition.findMany({
            where: {
              ...competition,
              ...(own || q.student || q.department || department || q.gender
                ? { entries: { some: { studentId } } }
                : {}),
            },
            select: { name: true, startDate: true, sportId: true, level: true, status: true },
            orderBy: { startDate: 'asc' },
            take: EXPORT_CAP + 1,
          }),
      gym || own
        ? []
        : prisma.trainingSession.findMany({
            where: { sportId, startsAt: range, coachId: q.coach },
            select: {
              id: true,
              sportId: true,
              coachId: true,
              coach: { select: { user: { select: { fullName: true } } } },
            },
            take: EXPORT_CAP + 1,
          }),
    ]);
    if (
      attendance.length > 100000 ||
      [entries, applications, workouts, awards, events, sessions].some((a) => a.length > EXPORT_CAP)
    )
      throw badRequest('Narrow the date range or select a sport.');

    const groups = new Map<
      string,
      { present: number; total: number; medals: Set<string>; entries: number }
    >();
    function stats(key: string) {
      let s = groups.get(key);
      if (!s) {
        s = { present: 0, total: 0, medals: new Set(), entries: 0 };
        groups.set(key, s);
      }
      return s;
    }
    const rate = (key: string) => pct(stats(key).present, stats(key).total);
    const name = (id: string) =>
      athletes.get(id)?.user.fullName ?? people.find((p) => p.id === id)?.user.fullName ?? '';
    const sportNames = new Map(sports.map((s) => [s.id, s.name]));
    const sport = (id: string) => sportNames.get(id) ?? '';
    const keys = (id: string, sid: string) => [
      'all',
      'a' + id,
      'd' + athletes.get(id)?.department,
      's' + sid,
    ];
    const dates = new Set<string>(),
      months = new Set<string>();
    for (const a of attendance) {
      const date = day(a.session.startsAt),
        month = date.slice(0, 7);
      dates.add(date);
      months.add(month);
      for (const k of [
        ...keys(a.studentId, a.session.sportId),
        'm' + month,
        't' + date,
        'c' + a.session.id,
      ]) {
        const s = stats(k);
        if (a.status !== 'EXCUSED') s.total++;
        if (a.status === 'PRESENT' || a.status === 'LATE') s.present++;
      }
    }
    const medals = { GOLD: 0, SILVER: 0, BRONZE: 0 };
    const teams = new Set<string>();
    const wins: Cell[][] = [];
    for (const e of entries) {
      const r = e.result;
      const medal = r?.verifiedAt && r.medal !== 'NONE' ? r.medal : null;
      const key = e.teamName ? JSON.stringify([e.competitionId, e.eventName, e.teamName]) : e.id;
      const team = sport(e.competition.sportId) + ' · ' + e.teamName;
      if (e.teamName) teams.add(team);
      if (medal && !stats('all').medals.has(key)) {
        medals[medal]++;
        wins.push([
          e.competition.name,
          sport(e.competition.sportId),
          e.competition.level,
          e.eventName,
          e.teamName || name(e.studentId),
          medal,
        ]);
      }
      for (const k of [...keys(e.studentId, e.competition.sportId), 'b' + team]) {
        const s = stats(k);
        s.entries++;
        if (medal) s.medals.add(key);
      }
    }
    const odCounts: Record<string, number> = {};
    for (const a of applications) odCounts[a.status] = (odCounts[a.status] ?? 0) + 1;
    const upcoming = events.filter((e) => day(e.startDate) > day(new Date()));
    const totals: Record<string, number | null> = {
      Athletes: athletes.size,
      Active: active.size,
      Inactive: athletes.size - active.size,
    };
    if (!gym)
      Object.assign(totals, {
        'Attendance %': rate('all'),
        Entries: entries.length,
        Medals: stats('all').medals.size,
        Gold: medals.GOLD,
        Silver: medals.SILVER,
        Bronze: medals.BRONZE,
        Upcoming: upcoming.length,
      });
    if (od) totals['Pending OD'] = (odCounts.SUBMITTED ?? 0) + (odCounts.UNDER_REVIEW ?? 0);
    if (gym || wide || own) totals['Gym completed'] = workouts.filter((w) => w.completedAt).length;
    const breakdown = (bySport: boolean) => {
      const buckets = new Map<string, Set<string>>();
      for (const r of roster) {
        const k = bySport ? r.sportId : r.student.department;
        if (!buckets.has(k)) buckets.set(k, new Set());
        buckets.get(k)!.add(r.studentId);
      }
      return [...buckets]
        .map(([id, set]) => {
          const key = (bySport ? 's' : 'd') + id;
          return [
            bySport ? sport(id) : id,
            set.size,
            rate(key),
            stats(key).entries,
            stats(key).medals.size,
          ] as Cell[];
        })
        .sort((a, b) => Number(b[1]) - Number(a[1]));
    };
    const bySport = breakdown(true),
      byDept = breakdown(false);
    const players = ids
      .map(
        (id) =>
          [
            name(id),
            athletes.get(id)?.registerNo ?? people.find((p) => p.id === id)?.registerNo ?? '',
            athletes.get(id)?.department ?? '',
            active.has(id) ? 'Active' : 'Inactive',
            rate('a' + id),
            stats('a' + id).entries,
            stats('a' + id).medals.size,
          ] as Cell[],
      )
      .sort((a, b) => Number(b[6]) - Number(a[6]));
    const trend = [...months].map((m) => [m, rate('m' + m), stats('m' + m).total] as Cell[]);
    const tables: Record<string, ReportDef> = {};
    const add = (key: string, title: string, cols: string, rows: Cell[][]) => {
      tables[key] = report(title, cols.split('|'), rows);
    };
    if (!gym) {
      add(
        'athletes',
        'Athlete performance',
        'Athlete|Register no.|Department|Status|Attendance %|Entries|Medals',
        players,
      );
      add('sports', 'Sports participation', 'Sport|Athletes|Attendance %|Entries|Medals', bySport);
      if (!own)
        add(
          'departments',
          'Department participation',
          'Department|Athletes|Attendance %|Entries|Medals',
          byDept,
        );
      add('monthly', 'Monthly attendance', 'Month|Attendance %|Counted records', trend);
      add(
        'attendance',
        'Daily attendance',
        'Date|Athlete|Sport|Coach|Status',
        attendance.map((a) => [
          day(a.session.startsAt),
          name(a.studentId),
          sport(a.session.sportId),
          a.session.coach.user.fullName,
          a.status,
        ]),
      );
      add(
        'calendar',
        'Tournament calendar',
        'Date|Tournament|Sport|Level|Status',
        events.map((e) => [day(e.startDate), e.name, sport(e.sportId), e.level, e.status]),
      );
      add(
        'results',
        'Tournament entries and verified results',
        'Date|Tournament|Sport|Athlete|Event|Team|Rank|Medal',
        entries.map((e) => [
          day(e.competition.startDate),
          e.competition.name,
          sport(e.competition.sportId),
          name(e.studentId),
          e.eventName,
          e.teamName,
          e.result?.verifiedAt ? e.result.rank : null,
          e.result?.verifiedAt ? e.result.medal : null,
        ]),
      );
      add('medals', 'Verified medals', 'Tournament|Sport|Level|Event|Winner|Medal', wins);
      add(
        'teams',
        'Team standings',
        'Sport and team|Medals',
        [...teams]
          .map((t) => [t, stats('b' + t).medals.size] as Cell[])
          .sort((a, b) => Number(b[1]) - Number(a[1])),
      );
      if (!own) {
        const coaches = new Map<
          string,
          { label: string; sport: string; n: number; p: number; total: number }
        >();
        for (const s of sessions) {
          const key = s.coachId + s.sportId;
          const c = coaches.get(key) ?? {
            label: s.coach.user.fullName,
            sport: s.sportId,
            n: 0,
            p: 0,
            total: 0,
          };
          c.n++;
          c.p += stats('c' + s.id).present;
          c.total += stats('c' + s.id).total;
          coaches.set(key, c);
        }
        add(
          'coaches',
          'Coach activity',
          'Coach|Sport|Sessions|Attendance %|Sport medals',
          [...coaches.values()].map((c) => [
            c.label,
            sport(c.sport),
            c.n,
            pct(c.p, c.total),
            stats('s' + c.sport).medals.size,
          ]),
        );
      }
    }
    if (od)
      add(
        'od',
        'On-duty applications',
        'Submitted|Reference|Athlete|Status',
        applications.map((a) => [day(a.submittedAt), a.referenceNo, name(a.studentId), a.status]),
      );
    if (own || wide)
      add(
        'achievements',
        'Achievements',
        'Date|Athlete|Achievement',
        awards.map((a) => [day(a.achievedOn), name(a.studentId), a.title]),
      );
    if (own || wide || gym)
      add(
        'gym',
        'Gym participation',
        'Scheduled|Athlete|Completed|Minutes',
        workouts.map((g) => [
          day(g.scheduledAt),
          name(g.studentId),
          g.completedAt ? day(g.completedAt) : '—',
          g.durationMin,
        ]),
      );
    return {
      tables,
      totals,
      from,
      to,
      bySport,
      byDept,
      odCounts,
      days: [...dates].map((d) => ({ date: d, value: rate('t' + d) })),
    };
  }
  const data = await collect(year, q);
  const prior = previous && !q.from && !q.to ? await collect(previous, q) : null;
  const rows: Cell[][] = Object.entries(data.totals).map(([metric, v]) => [
    'Overview',
    metric,
    v,
    prior?.totals[metric] ?? null,
  ]);
  for (const [label, items, old] of [
    ['Sport', data.bySport, prior?.bySport],
    ['Department', data.byDept, prior?.byDept],
  ] as const) {
    if (gym || (own && label === 'Department')) continue;
    for (const r of items) {
      const before = old?.find((b) => b[0] === r[0]);
      for (const [i, m] of ['Athletes', 'Attendance %', 'Entries', 'Medals'].entries())
        rows.push([label + ' · ' + r[0], m, r[i + 1], before?.[i + 1] ?? null]);
    }
  }
  const annual = report(
    own || (q.student && !gym)
      ? 'Athlete performance report'
      : q.from || q.to || q.half
        ? 'Period summary'
        : 'Annual sports report',
    ['Group', 'Metric', year.label, prior ? previous!.label : 'Previous period'],
    rows,
  );
  const subtitle = [
    year.label + '  /  ' + data.from + ' to ' + data.to,
    ...[
      selected.length === 1 ? selected[0].name : '',
      q.department,
      q.gender,
      options.coaches.find((c) => c.id === q.coach)?.name,
      options.students.find((s) => s.id === q.student)?.name,
      own && people[0] ? people[0].user.fullName + ' · ' + people[0].registerNo : '',
      q.level,
    ].filter((v): v is string => !!v),
  ];
  const tables: Record<string, ReportDef> = { annual, ...data.tables };
  for (const table of Object.values(tables)) table.subtitle = subtitle;
  return {
    year: year.id,
    options,
    tables,
    totals: data.totals,
    prior: prior?.totals,
    previous: prior ? previous!.label : null,
    days: data.days,
    od: data.odCounts,
  };
}
