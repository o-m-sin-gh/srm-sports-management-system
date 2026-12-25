import { Prisma, Role } from '@prisma/client';
import { forbidden } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { Request } from 'express';

type U = NonNullable<Request['user']>;

export async function studentProfileId(userId: string) {
  const sp = await prisma.studentProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!sp) throw forbidden('No student profile is linked to this account');
  return sp.id;
}

/**
 * Single source of truth for "which applications may this user see".
 * - STUDENT:  own applications only
 * - DIRECTOR: everything
 * - HOD / COACH: read-only, only students enrolled in sports they oversee/coach,
 *   and never MEDICAL_LEAVE (health data is limited to the student and the Director)
 */
export async function applicationScope(user: U): Promise<Prisma.ApplicationWhereInput> {
  switch (user.role) {
    case Role.DIRECTOR:
      return {};
    case Role.STUDENT:
      return { studentId: await studentProfileId(user.id) };
    case Role.HOD:
    case Role.COACH: {
      const staff = await prisma.staffProfile.findUnique({
        where: { userId: user.id },
        include: { hodScopes: true, coachAssignments: true },
      });
      const sportIds =
        user.role === Role.HOD
          ? (staff?.hodScopes.map((s) => s.sportId) ?? [])
          : (staff?.coachAssignments.map((c) => c.sportId) ?? []);
      return {
        type: { not: 'MEDICAL_LEAVE' },
        student: { enrollments: { some: { sportId: { in: sportIds }, status: 'ACTIVE', academicYear: { isCurrent: true } } } },
      };
    }
    default:
      throw forbidden();
  }
}
