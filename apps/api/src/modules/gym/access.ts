import type { Prisma } from '@prisma/client';
import { forbidden, notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { visibleSportIds, type U } from '../common/access';

const current = { status: 'ACTIVE' as const, academicYear: { isCurrent: true } };

/**
 * Which athletes a staff member may see in gym lists: students actively enrolled this year.
 * Director and gym trainers see every such athlete; HODs and coaches only those in their sports.
 */
export async function athleteScope(user: U): Promise<Prisma.StudentProfileWhereInput> {
  switch (user.role) {
    case 'DIRECTOR':
    case 'GYM_TRAINER':
      return { enrollments: { some: current } };
    case 'HOD':
    case 'COACH': {
      const ids = (await visibleSportIds(user)) ?? [];
      return { enrollments: { some: { ...current, sportId: { in: ids } } } };
    }
    default:
      throw forbidden();
  }
}

/**
 * Per-athlete access.
 * - STUDENT: read-only, own data
 * - DIRECTOR / GYM_TRAINER: read and write for current athletes; read-only history for lapsed athletes
 * - HOD / COACH: read-only for athletes in their sports
 */
export async function athleteAccess(user: U, studentId: string): Promise<{ read: boolean; write: boolean }> {
  if (user.role === 'STUDENT') {
    const sp = await prisma.studentProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
    return { read: sp?.id === studentId, write: false };
  }
  if (!['DIRECTOR', 'HOD', 'COACH', 'GYM_TRAINER'].includes(user.role)) return { read: false, write: false };

  const inScope = (await prisma.studentProfile.count({ where: { id: studentId, ...(await athleteScope(user)) } })) > 0;
  let read = inScope;
  if (!read && (user.role === 'DIRECTOR' || user.role === 'GYM_TRAINER')) {
    const [sessions, plans] = await Promise.all([prisma.gymSession.count({ where: { studentId } }), prisma.workoutPlan.count({ where: { studentId } })]);
    read = sessions + plans > 0;
  }
  return { read, write: inScope && (user.role === 'DIRECTOR' || user.role === 'GYM_TRAINER') };
}

export async function requireAthlete(user: U, studentId: string, need: 'read' | 'write') {
  const a = await athleteAccess(user, studentId);
  if (!a.read) throw notFound('Athlete not found');
  if (need === 'write' && !a.write) throw forbidden('You can view this athlete but not change their gym records');
  return a;
}
