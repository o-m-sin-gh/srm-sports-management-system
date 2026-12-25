import { Router } from 'express';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { forbidden } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { asyncHandler, authenticate, requireRole } from '../../middleware/auth';

const router = Router();
router.use(authenticate);

router.get(
  '/academic-years',
  asyncHandler(async (_req, res) => {
    res.json({ items: await prisma.academicYear.findMany({ orderBy: { startDate: 'desc' }, select: { id: true, label: true, startDate: true, endDate: true, isCurrent: true } }) });
  }),
);

// Staff directory for the Director (e.g. to assign coaches to sports)
router.get(
  '/staff',
  requireRole(Role.DIRECTOR, Role.ADMIN),
  asyncHandler(async (req, res) => {
    const { role } = z.object({ role: z.nativeEnum(Role).optional() }).parse(req.query);
    if(req.user!.role==='ADMIN' && role!=='COACH') throw forbidden();
    const staff = await prisma.staffProfile.findMany({
      where: { user: { status: 'ACTIVE', ...(role ? { role } : {}) } },
      select: { id: true, employeeId: true, user: { select: { fullName: true, role: true } } },
      orderBy: { user: { fullName: 'asc' } },
    });
    res.json({ items: staff.map((s) => ({ staffId: s.id, employeeId: s.employeeId, fullName: s.user.fullName, role: s.user.role })) });
  }),
);

export default router;
