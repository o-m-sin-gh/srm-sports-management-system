import { Router } from 'express';
import { z } from 'zod';
import { forbidden, notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { csvCell } from '../../lib/csv';
import { asyncHandler, authenticate } from '../../middleware/auth';
import { visibleSportIds } from '../common/access';
import { addStatus, emptyStats, finishStats } from '../common/stats';
import { MedalTally, POINTS, athleteCounts, filterSchema, flat, isCounted, loadRows, medalRows, type Counts } from './queries';

const router = Router();
router.use(authenticate, (req, _res, next) => {
  if (req.user!.role !== 'DIRECTOR' && req.user!.role !== 'HOD') throw forbidden();
  next();
});

const byMedals = (a: Counts, b: Counts) => b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze;
const points = (c: Counts) => c.gold * POINTS.gold + c.silver * POINTS.silver + c.bronze * POINTS.bronze;

// ───────── summary ─────────
router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const f = filterSchema.parse(req.query);
    const verifiedOnly = f.verifiedOnly === 'true';
    const { rows, competitions } = await loadRows(req.user!, f);

    interface Group { key: string; label: string; comps: Set<string>; athletes: Set<string>; entries: number; tally: MedalTally }
    const newGroup = (key: string, label: string): Group => ({ key, label, comps: new Set(), athletes: new Set(), entries: 0, tally: new MedalTally() });
    const overall = new MedalTally();
    const athletes = new Set<string>();
    const groups = { sport: new Map<string, Group>(), level: new Map<string, Group>(), year: new Map<string, Group>() };
    const people = new Map<string, { id: string; name: string; registerNo: string; sports: Set<string>; c: ReturnType<typeof athleteCounts>; entries: number }>();

    for (const r of rows) {
      athletes.add(r.student.id);
      const keys: [Map<string, Group>, string, string][] = [
        [groups.sport, r.competition.sport.id, r.competition.sport.name],
        [groups.level, r.competition.level, r.competition.level],
        [groups.year, r.competition.academicYear.id, r.competition.academicYear.label],
      ];
      const counted = isCounted(r, verifiedOnly);
      for (const [map, key, label] of keys) {
        const g = map.get(key) ?? newGroup(key, label);
        map.set(key, g);
        g.comps.add(r.competition.id); g.athletes.add(r.student.id); g.entries++;
        if (counted) g.tally.add(r);
      }
      if (counted) overall.add(r);

      const p = people.get(r.student.id) ?? { id: r.student.id, name: r.student.user.fullName, registerNo: r.student.registerNo, sports: new Set<string>(), c: athleteCounts(), entries: 0 };
      p.entries++; p.sports.add(r.competition.sport.name);
      if (counted && r.result) p.c.add(r.result.medal);
      people.set(r.student.id, p);
    }

    const out = (m: Map<string, Group>) =>
      [...m.values()].map((g) => ({ key: g.key, label: g.label, competitions: g.comps.size, athletes: g.athletes.size, entries: g.entries, medals: g.tally.counts }))
        .sort((a, b) => byMedals(a.medals, b.medals) || b.entries - a.entries);

    res.json({
      verifiedOnly,
      totals: { competitions, athletes: athletes.size, entries: rows.length, medals: overall.counts },
      bySport: out(groups.sport),
      byLevel: out(groups.level),
      byYear: out(groups.year).sort((a, b) => b.label.localeCompare(a.label)),
      topAthletes: [...people.values()]
        .filter((p) => p.c.counts.total > 0)
        .map((p) => ({ id: p.id, name: p.name, registerNo: p.registerNo, sports: [...p.sports], entries: p.entries, medals: p.c.counts, points: points(p.c.counts) }))
        .sort((a, b) => b.points - a.points || byMedals(a.medals, b.medals))
        .slice(0, 10),
    });
  }),
);

// ───────── results table (paged) and CSV export ─────────
router.get(
  '/results',
  asyncHandler(async (req, res) => {
    const f = filterSchema.extend({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) }).parse(req.query);
    const { rows } = await loadRows(req.user!, f);
    const list = medalRows(rows, f);
    res.json({ items: list.slice((f.page - 1) * f.pageSize, f.page * f.pageSize).map(flat), total: list.length, page: f.page, pageSize: f.pageSize });
  }),
);

router.get(
  '/results.csv',
  asyncHandler(async (req, res) => {
    const f = filterSchema.parse(req.query);
    const { rows } = await loadRows(req.user!, f);
    const head = ['Competition', 'Level', 'Sport', 'Academic year', 'Date', 'Athlete', 'Register number', 'Event', 'Team', 'Rank', 'Medal', 'Score', 'Verified'];
    const lines = [head.join(',')];
    for (const r of medalRows(rows, f).map(flat)) {
      lines.push([
        r.competition.name, r.competition.level, r.sport, r.academicYear, r.competition.date.toISOString().slice(0, 10),
        r.athlete.name, r.athlete.registerNo, r.eventName, r.teamName, r.rank, r.medal, r.score, r.verified ? 'Yes' : 'No',
      ].map(csvCell).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="competition-results.csv"');
    res.send('\uFEFF' + lines.join('\r\n'));
  }),
);

// ───────── athlete performance profile ─────────
router.get(
  '/athletes/:id',
  asyncHandler(async (req, res) => {
    const studentId = z.string().uuid().parse(req.params.id);
    const ids = await visibleSportIds(req.user!);
    const sportFilter = ids ? { sportId: { in: ids } } : {};

    const student = await prisma.studentProfile.findUnique({
      where: { id: studentId },
      select: { id: true, registerNo: true, program: true, department: true, yearOfStudy: true, user: { select: { fullName: true, email: true } } },
    });
    const [enrolments, entries, records] = await Promise.all([
      prisma.sportEnrollment.findMany({
        where: { studentId, ...sportFilter }, orderBy: { academicYear: { startDate: 'desc' } },
        select: { id: true, status: true, position: true, sport: { select: { name: true } }, academicYear: { select: { label: true } } },
      }),
      prisma.competitionEntry.findMany({
        where: { studentId, competition: { status: { not: 'CANCELLED' }, ...sportFilter } },
        orderBy: { competition: { startDate: 'desc' } },
        select: {
          id: true, eventName: true, teamName: true,
          competition: { select: { id: true, name: true, level: true, startDate: true, sport: { select: { name: true } }, academicYear: { select: { label: true } } } },
          result: { select: { id: true, rank: true, medal: true, score: true, verifiedAt: true } },
        },
      }),
      prisma.attendanceRecord.findMany({ where: { studentId, session: sportFilter }, select: { status: true, session: { select: { sport: { select: { name: true } } } } } }),
    ]);
    // HODs only see athletes who belong to their sports
    if (!student || (ids && enrolments.length === 0 && entries.length === 0)) throw notFound('Athlete not found');

    const resultIds = entries.map((e) => e.result?.id).filter((x): x is string => !!x);
    const achievements = await prisma.achievement.findMany({
      where: { studentId, ...(ids ? { resultId: { in: resultIds } } : {}) },
      orderBy: { achievedOn: 'desc' }, select: { id: true, title: true, achievedOn: true },
    });

    const medals = athleteCounts();
    for (const e of entries) if (e.result?.verifiedAt) medals.add(e.result.medal);
    const attendance = new Map<string, ReturnType<typeof emptyStats>>();
    for (const r of records) {
      const s = attendance.get(r.session.sport.name) ?? emptyStats();
      addStatus(s, r.status);
      attendance.set(r.session.sport.name, s);
    }

    res.json({
      athlete: { id: student.id, fullName: student.user.fullName, email: student.user.email, registerNo: student.registerNo, program: student.program, department: student.department, yearOfStudy: student.yearOfStudy },
      medals: medals.counts,
      enrollments: enrolments.map((e) => ({ id: e.id, sport: e.sport.name, year: e.academicYear.label, status: e.status, position: e.position })),
      attendance: [...attendance.entries()].map(([sport, s]) => ({ sport, ...finishStats(s) })),
      entries: entries.map((e) => ({
        id: e.id, eventName: e.eventName, teamName: e.teamName, competition: e.competition,
        // Unverified results are shown as pending, never as figures
        result: e.result && { verified: !!e.result.verifiedAt, ...(e.result.verifiedAt ? { rank: e.result.rank, medal: e.result.medal, score: e.result.score } : {}) },
      })),
      achievements,
    });
  }),
);

export default router;
