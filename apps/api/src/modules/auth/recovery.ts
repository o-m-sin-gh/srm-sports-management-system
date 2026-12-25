import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import argon2 from 'argon2';
import { asyncHandler } from '../../middleware/auth';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { badRequest, HttpError } from '../../lib/errors';
import { signature, mode, lifetime } from '../../lib/mail';

const router = Router();
const limit = rateLimit({
  windowMs: 900000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Try again later.' } },
});
router.post(
  '/forgot-password',
  limit,
  asyncHandler(async (req, res) => {
    const email = z.string().trim().email().max(254).parse(req.body.email).toLowerCase();
    if (mode === 'off')
      throw new HttpError(
        503,
        'EMAIL_DISABLED',
        'Email recovery is unavailable. Contact your administrator.',
      );
    // Queue with a per-account cooldown. Never reveal whether an active account matched.
    await prisma.$executeRaw`INSERT INTO "EmailJob" ("id","userId","version","kind")
 SELECT gen_random_uuid()::text,u.id,u."sessionVersion",'RESET' FROM "User" u
 WHERE u.email=${email} AND u.status='ACTIVE' AND NOT EXISTS
 (SELECT 1 FROM "EmailJob" j WHERE j."userId"=u.id AND j.kind='RESET'
 AND j.version=u."sessionVersion" AND j."createdAt">CURRENT_TIMESTAMP - interval '2 minutes')`;
    res.status(202).json({ ok: true });
  }),
);

router.post(
  '/reset-password',
  limit,
  asyncHandler(async (req, res) => {
    const { token, password } = z
      .object({
        token: z.string().regex(/^[a-f0-9-]{36}\.[a-f0-9]{64}$/),
        password: z.string().min(12).max(128),
      })
      .parse(req.body);
    if (password.trim().length < 12) throw badRequest('Use at least 12 characters.');
    const [id, mac] = token.split('.');
    const job = await prisma.emailJob.findUnique({ where: { id } });
    const invalid = () => badRequest('Invalid or expired link. Request a new one.');
    if (
      !job ||
      job.kind !== 'RESET' ||
      Date.now() - job.createdAt.getTime() >= lifetime ||
      !timingSafeEqual(Buffer.from(signature(job)), Buffer.from(mac))
    )
      throw invalid();
    const passwordHash = await argon2.hash(password);
    await prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: job.userId, status: 'ACTIVE', sessionVersion: job.version },
        data: { passwordHash, temporaryUntil: null, sessionVersion: { increment: 1 } },
      });
      if (!changed.count) throw invalid();
      await tx.refreshToken.updateMany({
        where: { userId: job.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.emailJob.create({ data: { kind: 'CHANGED', userId: job.userId, version: job.version + 1 } });
      await audit(tx, { actorId: job.userId, action: 'auth.password_recovered', req });
    });
    res.json({ ok: true });
  }),
);
export default router;
