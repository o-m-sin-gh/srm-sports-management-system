import type { Request } from 'express';
import { forbidden, notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';

export type U = NonNullable<Request['user']>;
export interface SportAccess { read: boolean; write: boolean }

const NONE: SportAccess = { read: false, write: false };

export async function staffOf(userId: string) {
  return prisma.staffProfile.findUnique({
    where: { userId },
    include: { coachAssignments: { select: { sportId: true } }, hodScopes: { select: { sportId: true } } },
  });
}

/** Students count as enrolled only for ACTIVE enrolments in the current academic year. */
const currentEnrolment = { status: 'ACTIVE' as const, academicYear: { isCurrent: true } };

/**
 * One rule for who may read or change a sport's data:
 * DIRECTOR read+write; COACH read+write for assigned sports; HOD read for scoped sports;
 * STUDENT read (own enrolled sports only).
 */
export async function sportAccess(user: U, sportId: string): Promise<SportAccess> {
  switch (user.role) {
    case 'ADMIN':
    case 'DIRECTOR':
      return { read: true, write: true };
    case 'COACH': {
      const ok = !!(await staffOf(user.id))?.coachAssignments.some((c) => c.sportId === sportId);
      return { read: ok, write: ok };
    }
    case 'HOD': {
      const ok = !!(await staffOf(user.id))?.hodScopes.some((c) => c.sportId === sportId);
      return { read: ok, write: false };
    }
    case 'STUDENT': {
      const sp = await prisma.studentProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
      if (!sp) return NONE;
      const e = await prisma.sportEnrollment.findFirst({ where: { studentId: sp.id, sportId, ...currentEnrolment }, select: { id: true } });
      return { read: !!e, write: false };
    }
    default:
      return NONE;
  }
}

/** Unreadable sports return 404 (existence is not revealed); readable but not writable return 403. */
export async function requireSport(user: U, sportId: string, need: 'read' | 'write') {
  const a = await sportAccess(user, sportId);
  if (!a.read) throw notFound('Sport not found');
  if (need === 'write' && !a.write) throw forbidden('You can view this sport but not change it');
  return a;
}

/** Sport ids the user may read; null means every sport. */
export async function visibleSportIds(user: U): Promise<string[] | null> {
  switch (user.role) {
    case 'ADMIN':
    case 'DIRECTOR':
      return null;
    case 'COACH':
      return ((await staffOf(user.id))?.coachAssignments ?? []).map((c) => c.sportId);
    case 'HOD':
      return ((await staffOf(user.id))?.hodScopes ?? []).map((c) => c.sportId);
    case 'STUDENT': {
      const sp = await prisma.studentProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
      if (!sp) return [];
      const rows = await prisma.sportEnrollment.findMany({ where: { studentId: sp.id, ...currentEnrolment }, select: { sportId: true } });
      return rows.map((r) => r.sportId);
    }
    default:
      throw forbidden();
  }
}
