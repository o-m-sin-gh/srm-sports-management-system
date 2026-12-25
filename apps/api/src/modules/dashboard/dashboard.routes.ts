import { Router } from 'express';
import { AttendanceStatus } from '@prisma/client';
import { forbidden } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { DAY_MS, istDayStart } from '../../lib/time';
import { asyncHandler, authenticate } from '../../middleware/auth';
import { currentYear } from '../common/academic';
import { visibleSportIds } from '../common/access';
import { MedalTally, filterSchema, isCounted, loadRows } from '../intelligence/queries';
import { attendanceRows } from '../reports/data';

const router = Router();
router.use(authenticate);

const THRESHOLD = 75;
const MIN_SESSIONS = 3; // fewer counted sessions than this is too little evidence to flag an athlete
const rate = (recs: { status: AttendanceStatus }[]) => {
  const attended = recs.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
  const counted = attended + recs.filter((r) => r.status === 'ABSENT').length;
  return counted ? Math.round((attended / counted) * 100) : null;
};

/** One call for the Director's and HODs' overview. HODs get the same view limited to their sports. */
router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    if (user.role !== 'DIRECTOR' && user.role !== 'HOD' && user.role !== 'ADMIN') throw forbidden();
    const isDirector = user.role === 'DIRECTOR';
    const ids = await visibleSportIds(user);
    const [year, sports] = await Promise.all([
      currentYear(),
      prisma.sport.findMany({ where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    const sportIds = sports.map((s) => s.id);
    const empty = {
      year: year ? { label: year.label } : null, threshold: THRESHOLD, isDirector,
      kpis: { activeAthletes: 0, sports: sportIds.length, sessions30d: 0, attendanceRate30d: null as number | null, belowThreshold: 0, medals: { gold: 0, silver: 0, bronze: 0, total: 0 } },
      attention: [], weekly: [], lowAttendance: [], sports: [], staff: [], upcomingCompetitions: [], applications: null,
    };
    if (!year || sportIds.length === 0) return res.json(empty);

    const now = new Date();
    const since56 = new Date(now.getTime() - 56 * DAY_MS);
    const since30 = new Date(now.getTime() - 30 * DAY_MS);
    const [att, sessions, records, assignments, upcoming, medalData] = await Promise.all([
      attendanceRows(user, {}),
      prisma.trainingSession.findMany({
        where: { sportId: { in: sportIds }, startsAt: { gte: since56, lte: now } },
        select: { sportId: true, coachId: true, startsAt: true, endsAt: true, _count: { select: { attendance: true } } },
      }),
      prisma.attendanceRecord.findMany({
        where: { session: { sportId: { in: sportIds }, startsAt: { gte: since56, lte: now } } },
        select: { status: true, session: { select: { sportId: true, startsAt: true } } },
      }),
      prisma.coachAssignment.findMany({ where: { sportId: { in: sportIds } }, select: { sport: { select: { name: true } }, coach: { select: { id: true, user: { select: { fullName: true } } } } } }),
      prisma.competition.findMany({
        where: { sportId: { in: sportIds }, status: { in: ['PLANNED', 'REGISTRATION_OPEN', 'ONGOING'] }, endDate: { gte: istDayStart(now) } },
        orderBy: { startDate: 'asc' }, take: 5,
        select: { id: true, name: true, level: true, status: true, startDate: true, endDate: true, sport: { select: { name: true } }, _count: { select: { entries: true } } },
      }),
      loadRows(user, filterSchema.parse({ academicYearId: year.id })),
    ]);

    // Attendance: year-wide athlete figures drive the "needs attention" list
    const active = att.rows.filter((r) => r.enrollment === 'ACTIVE');
    const low = active.filter((r) => r.counted >= MIN_SESSIONS && r.percentage !== null && r.percentage < THRESHOLD).sort((a, b) => a.percentage! - b.percentage!);

    // Windows: last 30 days and eight 7-day buckets
    const in30 = (d: Date) => d >= since30;
    const recs30 = records.filter((r) => in30(r.session.startsAt));
    const weekly = Array.from({ length: 8 }, (_, i) => {
      const start = new Date(since56.getTime() + i * 7 * DAY_MS);
      const end = new Date(start.getTime() + 7 * DAY_MS);
      return {
        weekStart: start.toISOString(),
        sessions: sessions.filter((s) => s.startsAt >= start && s.startsAt < end).length,
        rate: rate(records.filter((r) => r.session.startsAt >= start && r.session.startsAt < end)),
      };
    });

    // Sessions that finished in the last 30 days with no attendance recorded
    const unmarked = sessions.filter((s) => in30(s.startsAt) && s.endsAt < now && s._count.attendance === 0);

    // Medals
    const overall = new MedalTally();
    const perSport = new Map<string, MedalTally>();
    for (const r of medalData.rows.filter((x) => isCounted(x, true))) {
      overall.add(r);
      const t = perSport.get(r.competition.sport.id) ?? new MedalTally();
      t.add(r); perSport.set(r.competition.sport.id, t);
    }

    const sportRows = sports.map((s) => {
      const recs = recs30.filter((r) => r.session.sportId === s.id);
      return {
        id: s.id, name: s.name,
        athletes: active.filter((r) => r.sportId === s.id).length,
        sessions30d: sessions.filter((x) => x.sportId === s.id && in30(x.startsAt)).length,
        rate30d: rate(recs),
        belowThreshold: low.filter((r) => r.sportId === s.id).length,
        medals: perSport.get(s.id)?.counts ?? { gold: 0, silver: 0, bronze: 0, total: 0 },
      };
    });

    // Staff monitoring: one row per coach with their sports and recent activity
    const coaches = new Map<string, { staffId: string; name: string; sports: string[] }>();
    for (const a of assignments) {
      const c = coaches.get(a.coach.id) ?? { staffId: a.coach.id, name: a.coach.user.fullName, sports: [] };
      c.sports.push(a.sport.name); coaches.set(a.coach.id, c);
    }
    const staff = [...coaches.values()].map((c) => ({
      ...c,
      sessions30d: sessions.filter((s) => s.coachId === c.staffId && in30(s.startsAt)).length,
      missingAttendance: unmarked.filter((s) => s.coachId === c.staffId).length,
    })).sort((a, b) => b.missingAttendance - a.missingAttendance || a.name.localeCompare(b.name));

    // Director-only: applications and results awaiting action
    let applications: { pending: number; meetings: number; oldestPendingDays: number | null } | null = null;
    let awaitingVerification = 0;
    if (isDirector) {
      const [pending, meetings, oldest, unverified] = await Promise.all([
        prisma.application.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
        prisma.application.count({ where: { status: 'MEETING_REQUESTED' } }),
        prisma.application.findFirst({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } }, orderBy: { submittedAt: 'asc' }, select: { submittedAt: true } }),
        prisma.result.count({ where: { verifiedAt: null } }),
      ]);
      applications = { pending, meetings, oldestPendingDays: oldest ? Math.floor((now.getTime() - oldest.submittedAt.getTime()) / DAY_MS) : null };
      awaitingVerification = unverified;
    }

    const attention: { id: string; tone: 'warn' | 'info'; text: string; link: string }[] = [];
    if (applications && applications.pending > 0) attention.push({ id: 'apps', tone: 'warn', text: `${applications.pending} application${applications.pending > 1 ? 's' : ''} waiting for a decision${applications.oldestPendingDays ? `, the oldest for ${applications.oldestPendingDays} day${applications.oldestPendingDays > 1 ? 's' : ''}` : ''}`, link: '/applications?status=SUBMITTED' });
    if (awaitingVerification > 0) attention.push({ id: 'verify', tone: 'warn', text: `${awaitingVerification} competition result${awaitingVerification > 1 ? 's' : ''} awaiting your verification`, link: '/competitions?status=COMPLETED' });
    if (unmarked.length > 0) attention.push({ id: 'unmarked', tone: 'warn', text: `${unmarked.length} session${unmarked.length > 1 ? 's' : ''} in the last 30 days ended without attendance recorded`, link: '/reports?report=training' });
    if (low.length > 0) attention.push({ id: 'low', tone: 'info', text: `${low.length} athlete${low.length > 1 ? 's are' : ' is'} below ${THRESHOLD}% attendance`, link: `/reports?report=attendance&below=${THRESHOLD}` });
    if (applications && applications.meetings > 0) attention.push({ id: 'meet', tone: 'info', text: `${applications.meetings} meeting${applications.meetings > 1 ? 's' : ''} requested with students`, link: '/applications?status=MEETING_REQUESTED' });

    res.json({
      year: { label: year.label }, threshold: THRESHOLD, isDirector,
      kpis: {
        activeAthletes: new Set(active.map((r) => r.studentId)).size, sports: sportIds.length,
        sessions30d: sessions.filter((s) => in30(s.startsAt)).length, attendanceRate30d: rate(recs30),
        belowThreshold: low.length, medals: overall.counts,
      },
      attention, weekly,
      lowAttendance: low.slice(0, 8).map((r) => ({ studentId: r.studentId, name: r.name, registerNo: r.registerNo, sport: r.sport, percentage: r.percentage, counted: r.counted })),
      sports: sportRows, staff,
      upcomingCompetitions: upcoming.map((c) => ({ id: c.id, name: c.name, level: c.level, status: c.status, startDate: c.startDate, endDate: c.endDate, sport: c.sport.name, entries: c._count.entries })),
      applications,
    });
  }),
);

export default router;
