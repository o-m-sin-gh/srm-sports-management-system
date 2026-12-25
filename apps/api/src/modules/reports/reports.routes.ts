import { Router, type Response } from 'express';
import { z } from 'zod';
import { ApplicationStatus, ApplicationType, Prisma, Role } from '@prisma/client';
import { audit } from '../../lib/audit';
import { badRequest, forbidden } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { DAY_MS, IST } from '../../lib/time';
import { asyncHandler, authenticate } from '../../middleware/auth';
import { visibleSportIds } from '../common/access';
import { filterSchema, flat, isCounted, loadRows, MedalTally, medalRows } from '../intelligence/queries';
import { athleteScope } from '../gym/access';
import { EXPORT_CAP, attendanceRows } from './data';
import { render, type Format, type ReportDef } from './render';

import { analytics, analyticsFilters } from './analytics';
const router = Router();
router.use(authenticate);

const format = z.enum(['csv', 'xlsx', 'pdf']).default('xlsx');
const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric' });
const time = (d: Date) => d.toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit' });
const allow = (role: Role, ...roles: Role[]) => { if (!roles.includes(role)) throw forbidden(); };

/** Render, audit and send. Exports contain personal data, so every one is logged. */
async function deliver(req: Parameters<typeof audit>[1]['req'], res: Response, name: string, fmt: Format, def: ReportDef, filters: Prisma.InputJsonValue) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req!.user!.id }, select: { fullName: true } });
  const out = await render(def, fmt, { generatedBy: user.fullName, generatedAt: new Date() });
  await audit(prisma, { action: 'report.export', entityType: 'Report', entityId: name, metadata: { format: fmt, rows: def.rows.length, filters }, req });
  res.setHeader('Content-Type', out.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${name}-report.${out.ext}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(out.buffer);
}

// ───────── attendance ─────────
router.get(
  '/attendance',
  asyncHandler(async (req, res) => {
    allow(req.user!.role, 'DIRECTOR', 'ADMIN', 'HOD', 'COACH');
    const q = z.object({
      format, sportId: z.string().uuid().optional(), academicYearId: z.string().uuid().optional(),
      below: z.coerce.number().min(1).max(100).optional(),
    }).parse(req.query);
    const { year, rows } = await attendanceRows(req.user!, q);
    const shown = q.below ? rows.filter((r) => r.percentage !== null && r.percentage < q.below!) : rows;
    if (shown.length > EXPORT_CAP) throw badRequest('Too many rows. Choose a single sport.');
    const attended = shown.reduce((s, r) => s + r.present + r.late, 0);
    const counted = shown.reduce((s, r) => s + r.counted, 0);
    const sportName = q.sportId ? rows.find((r) => r.sportId === q.sportId)?.sport : undefined;

    await deliver(req, res, 'attendance', q.format, {
      title: 'Attendance report',
      subtitle: [`Academic year: ${year?.label ?? 'none set'}`, `Sport: ${sportName ?? 'all sports you can access'}`, q.below ? `Only athletes below ${q.below}%` : 'All enrolled athletes',
        'Attendance % = (present + late) / (present + late + absent). Excused sessions are left out.'],
      summary: [['Athletes', shown.length], ['Overall attendance', counted ? `${Math.round((attended / counted) * 100)}%` : 'no sessions counted']],
      columns: [
        { key: 'sport', header: 'Sport', weight: 1.2 }, { key: 'name', header: 'Athlete', weight: 2 }, { key: 'registerNo', header: 'Register no.', weight: 1.6 },
        { key: 'enrollment', header: 'Enrollment', weight: 1 }, { key: 'present', header: 'Present', align: 'right', weight: 0.8 }, { key: 'late', header: 'Late', align: 'right', weight: 0.7 },
        { key: 'absent', header: 'Absent', align: 'right', weight: 0.8 }, { key: 'excused', header: 'Excused', align: 'right', weight: 0.8 }, { key: 'counted', header: 'Counted', align: 'right', weight: 0.8 },
        { key: 'percentage', header: 'Attendance %', align: 'right', weight: 1 },
      ],
      rows: shown.map((r) => ({ ...r, enrollment: r.enrollment.charAt(0) + r.enrollment.slice(1).toLowerCase(), percentage: r.percentage })),
    }, { sportId: q.sportId ?? null, academicYearId: q.academicYearId ?? null, below: q.below ?? null });
  }),
);

// ───────── training sessions ─────────
router.get(
  '/training',
  asyncHandler(async (req, res) => {
    allow(req.user!.role, 'DIRECTOR', 'ADMIN', 'HOD', 'COACH');
    const q = z.object({ format, sportId: z.string().uuid().optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional() }).parse(req.query);
    const to = q.to ?? new Date();
    const from = q.from ?? new Date(to.getTime() - 30 * DAY_MS);
    const ids = await visibleSportIds(req.user!);
    if (q.sportId && ids && !ids.includes(q.sportId)) throw badRequest('You cannot report on that sport');

    const sessions = await prisma.trainingSession.findMany({
      where: { AND: [ids ? { sportId: { in: ids } } : {}, q.sportId ? { sportId: q.sportId } : {}, { startsAt: { gte: from, lte: to } }] },
      orderBy: { startsAt: 'asc' }, take: EXPORT_CAP + 1,
      select: { id: true, title: true, type: true, venue: true, startsAt: true, endsAt: true, sport: { select: { name: true } }, coach: { select: { user: { select: { fullName: true } } } } },
    });
    if (sessions.length > EXPORT_CAP) throw badRequest('Too many sessions. Narrow the dates or choose a sport.');
    const grouped = await prisma.attendanceRecord.groupBy({ by: ['sessionId', 'status'], where: { sessionId: { in: sessions.map((s) => s.id) } }, _count: { _all: true } });
    const counts = new Map<string, Record<string, number>>();
    for (const g of grouped) counts.set(g.sessionId, { ...(counts.get(g.sessionId) ?? {}), [g.status]: g._count._all });
    const now = new Date();

    const rows = sessions.map((s) => {
      const c = counts.get(s.id) ?? {};
      const marked = (c.PRESENT ?? 0) + (c.LATE ?? 0) + (c.ABSENT ?? 0) + (c.EXCUSED ?? 0);
      return {
        date: day(s.startsAt), time: `${time(s.startsAt)} to ${time(s.endsAt)}`, sport: s.sport.name, title: s.title,
        type: s.type.charAt(0) + s.type.slice(1).toLowerCase().replace('_', ' '), coach: s.coach.user.fullName, venue: s.venue ?? '',
        present: c.PRESENT ?? 0, late: c.LATE ?? 0, absent: c.ABSENT ?? 0, excused: c.EXCUSED ?? 0,
        taken: marked > 0 ? 'Yes' : s.endsAt > now ? 'Not yet held' : 'No',
      };
    });
    const missing = rows.filter((r) => r.taken === 'No').length;

    await deliver(req, res, 'training', q.format, {
      title: 'Training sessions report',
      subtitle: [`Period: ${day(from)} to ${day(to)}`, `Sport: ${q.sportId ? sessions[0]?.sport.name ?? 'selected sport' : 'all sports you can access'}`],
      summary: [['Sessions', rows.length], ['Held without attendance recorded', missing]],
      columns: [
        { key: 'date', header: 'Date', weight: 1.1 }, { key: 'time', header: 'Time', weight: 1.6 }, { key: 'sport', header: 'Sport', weight: 1.1 }, { key: 'title', header: 'Session', weight: 2 },
        { key: 'type', header: 'Type', weight: 1 }, { key: 'coach', header: 'Coach', weight: 1.5 }, { key: 'venue', header: 'Venue', weight: 1.4 },
        { key: 'present', header: 'Present', align: 'right', weight: 0.8 }, { key: 'late', header: 'Late', align: 'right', weight: 0.7 }, { key: 'absent', header: 'Absent', align: 'right', weight: 0.8 },
        { key: 'excused', header: 'Excused', align: 'right', weight: 0.8 }, { key: 'taken', header: 'Attendance taken', weight: 1.2 },
      ],
      rows,
    }, { sportId: q.sportId ?? null, from: from.toISOString(), to: to.toISOString() });
  }),
);

// ───────── gym ─────────
router.get(
  '/gym',
  asyncHandler(async (req, res) => {
    allow(req.user!.role, 'DIRECTOR', 'HOD', 'COACH', 'GYM_TRAINER');
    const q = z.object({ format, from: z.coerce.date().optional(), to: z.coerce.date().optional() }).parse(req.query);
    const to = q.to ?? new Date();
    const from = q.from ?? new Date(to.getTime() - 30 * DAY_MS);
    const now = new Date();
    const sessions = await prisma.gymSession.findMany({
      where: { student: await athleteScope(req.user!), scheduledAt: { gte: from, lte: to } }, take: EXPORT_CAP + 1,
      select: { studentId: true, scheduledAt: true, completedAt: true, sets: { select: { reps: true, weightKg: true } }, student: { select: { registerNo: true, user: { select: { fullName: true } } } } },
    });
    if (sessions.length > EXPORT_CAP) throw badRequest('Too many sessions. Narrow the dates.');

    const people = new Map<string, { name: string; registerNo: string; done: number; missed: number; upcoming: number; sets: number; volume: number }>();
    for (const s of sessions) {
      const p = people.get(s.studentId) ?? { name: s.student.user.fullName, registerNo: s.student.registerNo, done: 0, missed: 0, upcoming: 0, sets: 0, volume: 0 };
      if (s.completedAt) p.done++; else if (s.scheduledAt < now) p.missed++; else p.upcoming++;
      for (const x of s.sets) { p.sets++; if (x.weightKg != null && x.reps != null) p.volume += Number(x.weightKg.toString()) * x.reps; }
      people.set(s.studentId, p);
    }
    const rows = [...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ name: p.name, registerNo: p.registerNo, done: p.done, missed: p.missed, upcoming: p.upcoming, sets: p.sets, volume: Math.round(p.volume) }));

    await deliver(req, res, 'gym', q.format, {
      title: 'Gym activity report',
      subtitle: [`Period: ${day(from)} to ${day(to)}`, 'Missed = scheduled in the past and never completed. Volume = sets of weight x reps, in kg.'],
      summary: [['Athletes', rows.length], ['Sessions completed', rows.reduce((t, r) => t + r.done, 0)], ['Sessions missed', rows.reduce((t, r) => t + r.missed, 0)]],
      columns: [
        { key: 'name', header: 'Athlete', weight: 2 }, { key: 'registerNo', header: 'Register no.', weight: 1.6 }, { key: 'done', header: 'Completed', align: 'right' },
        { key: 'missed', header: 'Missed', align: 'right' }, { key: 'upcoming', header: 'Upcoming', align: 'right' }, { key: 'sets', header: 'Sets logged', align: 'right' }, { key: 'volume', header: 'Volume (kg)', align: 'right' },
      ],
      rows,
    }, { from: from.toISOString(), to: to.toISOString() });
  }),
);

// ───────── competition results ─────────
router.get(
  '/competitions',
  asyncHandler(async (req, res) => {
    allow(req.user!.role, 'DIRECTOR', 'ADMIN', 'HOD');
    const q = filterSchema.extend({ format }).parse(req.query);
    const { rows } = await loadRows(req.user!, q);
    const list = medalRows(rows, q).map(flat);
    const tally = new MedalTally();
    rows.filter((r) => isCounted(r, q.verifiedOnly === 'true')).forEach((r) => tally.add(r));
    const t = tally.counts;

    await deliver(req, res, 'competitions', q.format, {
      title: 'Competition results report',
      subtitle: [q.verifiedOnly === 'true' ? 'Verified results only' : 'Includes unverified results', 'A team medal counts once in the medal summary.'],
      summary: [['Gold', t.gold], ['Silver', t.silver], ['Bronze', t.bronze], ['Total medals', t.total], ['Result rows', list.length]],
      columns: [
        { key: 'competition', header: 'Competition', weight: 2.4 }, { key: 'level', header: 'Level', weight: 1.2 }, { key: 'sport', header: 'Sport', weight: 1 }, { key: 'year', header: 'Year', weight: 0.9 },
        { key: 'date', header: 'Date', weight: 1 }, { key: 'athlete', header: 'Athlete', weight: 1.7 }, { key: 'registerNo', header: 'Register no.', weight: 1.5 },
        { key: 'event', header: 'Event / team', weight: 1.5 }, { key: 'rank', header: 'Rank', align: 'right', weight: 0.6 }, { key: 'medal', header: 'Medal', weight: 0.8 }, { key: 'score', header: 'Score', weight: 0.9 },
        { key: 'verified', header: 'Verified', weight: 0.8 },
      ],
      rows: list.map((r) => ({
        competition: r.competition.name, level: r.competition.level.replace('_', '-').toLowerCase(), sport: r.sport, year: r.academicYear, date: day(r.competition.date),
        athlete: r.athlete.name, registerNo: r.athlete.registerNo, event: [r.eventName, r.teamName].filter(Boolean).join(' / '), rank: r.rank,
        medal: r.medal === 'NONE' ? '' : r.medal.charAt(0) + r.medal.slice(1).toLowerCase(), score: r.score, verified: r.verified ? 'Yes' : 'No',
      })),
    }, { ...q, from: q.from?.toISOString() ?? null, to: q.to?.toISOString() ?? null, medal: q.medal ?? null, sportId: q.sportId ?? null, academicYearId: q.academicYearId ?? null, level: q.level ?? null, q: q.q ?? null });
  }),
);

// ───────── applications (Director only: includes medical leave) ─────────
router.get(
  '/applications',
  asyncHandler(async (req, res) => {
    allow(req.user!.role, 'DIRECTOR');
    const q = z.object({
      format, status: z.nativeEnum(ApplicationStatus).optional(), type: z.nativeEnum(ApplicationType).optional(),
      from: z.coerce.date().optional(), to: z.coerce.date().optional(),
    }).parse(req.query);
    const apps = await prisma.application.findMany({
      where: { status: q.status, type: q.type, ...(q.from || q.to ? { submittedAt: { gte: q.from, lte: q.to } } : {}) },
      orderBy: { submittedAt: 'desc' }, take: EXPORT_CAP + 1,
      select: { referenceNo: true, type: true, subject: true, fromDate: true, toDate: true, status: true, submittedAt: true, decidedAt: true, student: { select: { registerNo: true, department: true, user: { select: { fullName: true } } } } },
    });
    if (apps.length > EXPORT_CAP) throw badRequest('Too many applications. Narrow the dates or filters.');
    const pretty = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
    const byStatus = new Map<string, number>();
    apps.forEach((a) => byStatus.set(a.status, (byStatus.get(a.status) ?? 0) + 1));

    await deliver(req, res, 'applications', q.format, {
      title: 'Applications report',
      subtitle: [q.from || q.to ? `Submitted ${q.from ? `from ${day(q.from)} ` : ''}${q.to ? `until ${day(q.to)}` : ''}` : 'All submission dates', q.status ? `Status: ${pretty(q.status)}` : 'All statuses', q.type ? `Type: ${pretty(q.type)}` : 'All types'],
      summary: [['Applications', apps.length], ...[...byStatus.entries()].map(([k, v]) => [pretty(k), v] as [string, number])],
      columns: [
        { key: 'ref', header: 'Reference', weight: 1.6 }, { key: 'student', header: 'Student', weight: 1.8 }, { key: 'registerNo', header: 'Register no.', weight: 1.5 }, { key: 'department', header: 'Department', weight: 1.5 },
        { key: 'type', header: 'Type', weight: 1.1 }, { key: 'subject', header: 'Subject', weight: 2.2 }, { key: 'from', header: 'From', weight: 1 }, { key: 'to', header: 'To', weight: 1 },
        { key: 'status', header: 'Status', weight: 1.2 }, { key: 'submitted', header: 'Submitted', weight: 1 }, { key: 'decided', header: 'Decided', weight: 1 },
      ],
      rows: apps.map((a) => ({
        ref: a.referenceNo, student: a.student.user.fullName, registerNo: a.student.registerNo, department: a.student.department, type: pretty(a.type), subject: a.subject,
        from: day(a.fromDate), to: day(a.toDate), status: pretty(a.status), submitted: day(a.submittedAt), decided: a.decidedAt ? day(a.decidedAt) : '',
      })),
    }, { status: q.status ?? null, type: q.type ?? null, from: q.from?.toISOString() ?? null, to: q.to?.toISOString() ?? null });
  }),
);

router.get('/analytics',asyncHandler(async(req,res)=>{
  const filters = analyticsFilters.parse(req.query);
  const result = await analytics(req.user!,filters);
  res.setHeader('Cache-Control','private, no-store');
  if(req.query.format){
    const key=z.string().parse(req.query.table);
    if(!Object.hasOwn(result.tables,key)) throw forbidden();
    return deliver(req,res,key,format.parse(req.query.format),result.tables[key],filters);
  }
  res.json(result);
}));
export default router;
