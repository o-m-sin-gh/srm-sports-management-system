import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { asyncHandler, authenticate } from '../../middleware/auth';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = z
      .object({
        unreadOnly: z.enum(['true', 'false']).default('false'),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(20),
      })
      .parse(req.query);
    const where = { userId: req.user!.id, ...(q.unreadOnly === 'true' ? { readAt: null } : {}) };
    const [items, total, unread] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId: req.user!.id, readAt: null } }),
    ]);
    res.json({ items, total, unread, page: q.page, pageSize: q.pageSize });
  }),
);

router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const r = await prisma.notification.updateMany({ where: { userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
    res.json({ updated: r.count });
  }),
);

router.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const r = await prisma.notification.updateMany({ where: { id, userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
    if (r.count === 0) {
      const exists = await prisma.notification.findFirst({ where: { id, userId: req.user!.id } });
      if (!exists) throw notFound('Notification not found');
    }
    res.status(204).end();
  }),
);

export default router;
