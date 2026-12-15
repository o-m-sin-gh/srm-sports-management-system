import { Router } from 'express';
import { z } from 'zod';
import { EnrollmentStatus } from '@prisma/client';
import { audit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { notifyMany } from '../../lib/notify';
import { prisma } from '../../lib/prisma';
import { asyncHandler, authenticate } from '../../middleware/auth';
import { requireSport } from '../common/access';

const router = Router();
router.use(authenticate);

const body = z.object({
  status: z.nativeEnum(EnrollmentStatus).optional(),
  position: z.string().trim().max(60).nullable().optional(),
});

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const b = body.parse(req.body);
    const e = await prisma.sportEnrollment.findUnique({
      where: { id },
      include: { sport: { select: { name: true } }, student: { select: { userId: true } } },
    });
    if (!e) throw notFound('Enrollment not found');
    await requireSport(req.user!, e.sportId, 'write');

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.sportEnrollment.update({ where: { id }, data: { status: b.status, position: b.position } });
      if (b.status && b.status !== e.status) {
        const verb = { ACTIVE: 'reactivated', PAUSED: 'paused', WITHDRAWN: 'ended' }[b.status];
        await notifyMany(tx, [e.student.userId], {
          type: 'SYSTEM',
          title: `${e.sport.name} enrolment ${verb}`,
          body: `Your ${e.sport.name} enrolment has been ${verb}.`,
          link: '/my-sports',
        });
      }
      await audit(tx, { action: 'enrollment.update', entityType: 'SportEnrollment', entityId: id, metadata: { from: e.status, ...b }, req });
      return u;
    });
    res.json(updated);
  }),
);

export default router;
