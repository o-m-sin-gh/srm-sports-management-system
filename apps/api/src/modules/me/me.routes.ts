import { Router } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { asyncHandler, authenticate, requireRole } from '../../middleware/auth';
import { studentProfileId } from '../applications/applications.scope';
import { athleteGymView } from '../gym/view';
import { addStatus, emptyStats, finishStats } from '../common/stats';

const router = Router();
router.use(authenticate);

/** The student's sports profile: enrolments with attendance, upcoming sessions, recent attendance. */
router.get(
  '/sports',
  requireRole(Role.STUDENT),
  asyncHandler(async (req, res) => {
    const studentId = await studentProfileId(req.user!.id);

    const [profile, enrolments, records] = await Promise.all([
      prisma.studentProfile.findUniqueOrThrow({
        where: { id: studentId },
        select: { registerNo: true, program: true, department: true, yearOfStudy: true, user: { select: { fullName: true, email: true } } },
      }),
      prisma.sportEnrollment.findMany({
        where: { studentId },
        orderBy: { academicYear: { startDate: 'desc' } },
        select: {
          id: true, status: true, position: true, enrolledAt: true, sportId: true,
          sport: { select: { id: true, name: true, category: true, coaches: { select: { coach: { select: { user: { select: { fullName: true } } } } } } } },
          academicYear: { select: { label: true, isCurrent: true, startDate: true, endDate: true } },
        },
      }),
      prisma.attendanceRecord.findMany({
        where: { studentId },
        orderBy: { session: { startsAt: 'desc' } },
        select: {
          status: true, remarks: true,
          session: { select: { id: true, title: true, type: true, startsAt: true, sportId: true, sport: { select: { name: true } } } },
        },
      }),
    ]);

    const items = enrolments.map((e) => {
      const from = e.academicYear.startDate.getTime();
      const to = e.academicYear.endDate.getTime() + 86_400_000;
      const stats = emptyStats();
      for (const r of records) {
        const t = r.session.startsAt.getTime();
        if (r.session.sportId === e.sportId && t >= from && t < to) addStatus(stats, r.status);
      }
      return {
        id: e.id, status: e.status, position: e.position, enrolledAt: e.enrolledAt,
        sport: { id: e.sport.id, name: e.sport.name, category: e.sport.category },
        coaches: e.sport.coaches.map((c) => c.coach.user.fullName),
        academicYear: { label: e.academicYear.label, isCurrent: e.academicYear.isCurrent },
        attendance: finishStats(stats),
      };
    });

    const activeSportIds = enrolments.filter((e) => e.status === 'ACTIVE' && e.academicYear.isCurrent).map((e) => e.sportId);
    const upcoming = activeSportIds.length
      ? await prisma.trainingSession.findMany({
          where: { sportId: { in: activeSportIds }, startsAt: { gte: new Date() } },
          orderBy: { startsAt: 'asc' },
          take: 10,
          select: { id: true, title: true, type: true, venue: true, startsAt: true, endsAt: true, sport: { select: { name: true } } },
        })
      : [];

    res.json({
      profile: { fullName: profile.user.fullName, email: profile.user.email, registerNo: profile.registerNo, program: profile.program, department: profile.department, yearOfStudy: profile.yearOfStudy },
      enrollments: items,
      upcoming,
      recent: records.slice(0, 15).map((r) => ({
        status: r.status, remarks: r.remarks,
        session: { id: r.session.id, title: r.session.title, type: r.session.type, startsAt: r.session.startsAt, sportName: r.session.sport.name },
      })),
    });
  }),
);

/** Competitions the student has been entered in, with verified results, plus achievements. */
router.get(
  '/competitions',
  requireRole(Role.STUDENT),
  asyncHandler(async (req, res) => {
    const studentId = await studentProfileId(req.user!.id);
    const [entries, achievements] = await Promise.all([
      prisma.competitionEntry.findMany({
        where: { studentId, competition: { status: { not: 'CANCELLED' } } },
        orderBy: { competition: { startDate: 'desc' } },
        select: {
          id: true, eventName: true, teamName: true,
          competition: { select: { id: true, name: true, level: true, status: true, startDate: true, endDate: true, venue: true, city: true, sport: { select: { name: true } } } },
          result: { select: { rank: true, medal: true, score: true, verifiedAt: true } },
        },
      }),
      prisma.achievement.findMany({ where: { studentId }, orderBy: { achievedOn: 'desc' }, select: { id: true, title: true, achievedOn: true } }),
    ]);
    res.json({
      entries: entries.map((e) => ({
        id: e.id, eventName: e.eventName, teamName: e.teamName, competition: e.competition,
        // Students see a result only once the Director has verified it
        result: e.result ? (e.result.verifiedAt ? { status: 'VERIFIED' as const, rank: e.result.rank, medal: e.result.medal, score: e.result.score } : { status: 'PENDING' as const }) : null,
      })),
      achievements,
    });
  }),
);

/** The student's gym programme: plans, upcoming and past sessions, and progress per exercise. */
router.get(
  '/gym',
  requireRole(Role.STUDENT),
  asyncHandler(async (req, res) => {
    res.json(await athleteGymView(await studentProfileId(req.user!.id)));
  }),
);

export default router;
