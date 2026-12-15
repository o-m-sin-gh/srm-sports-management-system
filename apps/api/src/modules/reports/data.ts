import type { EnrollmentStatus } from '@prisma/client';
import { badRequest, notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { DAY_MS } from '../../lib/time';
import { currentYear } from '../common/academic';
import { visibleSportIds, type U } from '../common/access';
import { addStatus, emptyStats, finishStats, type AttendanceStats } from '../common/stats';

export const EXPORT_CAP = 20_000;

export interface AttendanceRow extends AttendanceStats {
  sportId: string; sport: string; studentId: string; name: string; registerNo: string; enrollment: EnrollmentStatus;
}

/** Per-athlete, per-sport attendance for an academic year, limited to the sports the user may see. */
export async function attendanceRows(user: U, f: { sportId?: string; academicYearId?: string }) {
  const ids = await visibleSportIds(user);
  if (f.sportId && ids && !ids.includes(f.sportId)) throw notFound('Sport not found');
  const year = f.academicYearId ? await prisma.academicYear.findUnique({ where: { id: f.academicYearId } }) : await currentYear();
  if (!year) return { year: null, rows: [] as AttendanceRow[] };

  const sportWhere = f.sportId ? { sportId: f.sportId } : ids ? { sportId: { in: ids } } : {};
  const [enrolments, records] = await Promise.all([
    prisma.sportEnrollment.findMany({
      where: { academicYearId: year.id, ...sportWhere },
      select: { status: true, sportId: true, sport: { select: { name: true } }, student: { select: { id: true, registerNo: true, user: { select: { fullName: true } } } } },
    }),
    prisma.attendanceRecord.findMany({
      where: { session: { ...sportWhere, startsAt: { gte: year.startDate, lt: new Date(year.endDate.getTime() + DAY_MS) } } },
      take: EXPORT_CAP * 5 + 1,
      select: { studentId: true, status: true, session: { select: { sportId: true } } },
    }),
  ]);
  if (records.length > EXPORT_CAP * 5) throw badRequest('Too many attendance records for one report. Choose a single sport.');

  const stats = new Map<string, AttendanceStats>();
  for (const r of records) {
    const key = `${r.session.sportId}|${r.studentId}`;
    const s = stats.get(key) ?? emptyStats();
    addStatus(s, r.status);
    stats.set(key, s);
  }
  const rows: AttendanceRow[] = enrolments
    .map((e) => ({
      sportId: e.sportId, sport: e.sport.name, studentId: e.student.id, name: e.student.user.fullName, registerNo: e.student.registerNo, enrollment: e.status,
      ...finishStats(stats.get(`${e.sportId}|${e.student.id}`) ?? emptyStats()),
    }))
    .sort((a, b) => a.sport.localeCompare(b.sport) || a.name.localeCompare(b.name));
  return { year, rows };
}
