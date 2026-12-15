import { conflict } from '../../lib/errors';
import { istDayStart } from '../../lib/time';
import { prisma } from '../../lib/prisma';

export async function currentYear() {
  return prisma.academicYear.findFirst({ where: { isCurrent: true } });
}

export async function requireCurrentYear() {
  const y = await currentYear();
  if (!y) throw conflict('No current academic year is set. Ask the Director to configure one.');
  return y;
}

/** The academic year whose date range contains `date` (compared by IST calendar day). */
export async function yearFor(date: Date) {
  return prisma.academicYear.findFirst({
    where: { startDate: { lte: date }, endDate: { gte: istDayStart(date) } },
  });
}
