import { checkPassword, newPassword } from './password';
import { createHash, randomBytes } from 'crypto';
import { Router, type Response } from 'express';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { User } from '@prisma/client';
import { env, isProd } from '../../config/env';
import { audit } from '../../lib/audit';
import { unauthorized, HttpError, badRequest } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { asyncHandler, authenticate } from '../../middleware/auth';

import recovery from './recovery';
const router = Router();
router.use(recovery);
const COOKIE = 'refresh_token';
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode < 400 || res.locals.setupRequired === true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } },
});

async function issueTokens(user: User, res: Response, previousId?: string) {
  const accessToken = jwt.sign({ role: user.role, version: user.sessionVersion }, env.JWT_ACCESS_SECRET, {
    subject: user.id,
    expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'],
  });
  const refresh = randomBytes(48).toString('base64url');
  const maxAge = env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000;
  await prisma.$transaction(async tx => {
    // Serialize issuance with password resets and account deactivation.
    const current = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User"
      WHERE id = ${user.id} AND "sessionVersion" = ${user.sessionVersion}
      AND status='ACTIVE' AND "temporaryUntil" IS NULL FOR UPDATE`;
    if (!current.length) throw unauthorized('Please sign in again');
    if (previousId) {
      const rotated = await tx.refreshToken.updateMany({
        where: { id: previousId, userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
      });
      if (!rotated.count) throw unauthorized('Session already refreshed. Please sign in again.');
    }
    await tx.refreshToken.create({
      data: { userId: user.id, tokenHash: sha256(refresh), expiresAt: new Date(Date.now() + maxAge) },
    });
  });
  res.cookie(COOKIE, refresh, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'strict',
    path: '/api/v1/auth',
    maxAge,
  });
  return accessToken;
}

const publicUser = (u: User) => ({ id: u.id, email: u.email, fullName: u.fullName, role: u.role });

router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = z
      .object({ email: z.string().trim().max(254).email().transform((e) => e.toLowerCase()), password: z.string().min(1).max(1024) })
      .parse(req.body);

    const user = await prisma.user.findUnique({ where: { email } });
    const ok = !!user && user.status === 'ACTIVE' && (await argon2.verify(user.passwordHash, password));
    if (!ok || !user) {
      await audit(prisma, { action: 'auth.login_failed', metadata: { email }, req });
      throw unauthorized('Invalid email or password');
    }

    if (user.temporaryUntil) {
      if (user.temporaryUntil <= new Date()) throw unauthorized('Temporary password expired. Request a reset.');
      if (!req.body.newPassword) res.locals.setupRequired = true;
      if (!req.body.newPassword) throw new HttpError(403, 'CHANGE_PASSWORD', 'Choose your own password to continue.');
      const next = newPassword.parse(req.body.newPassword);
      checkPassword(next);
      if (next === password) throw badRequest('Choose a different password with at least 12 characters.');
      const passwordHash = await argon2.hash(next);
      await prisma.$transaction(async tx => {
        const changed = await tx.user.updateMany({
          where: { id: user.id, sessionVersion: user.sessionVersion, temporaryUntil: { gt: new Date() }, status: 'ACTIVE' },
          data: { passwordHash, temporaryUntil: null, sessionVersion: { increment: 1 } },
        });
        if (!changed.count) throw unauthorized('Temporary password no longer valid.');
        await audit(tx, { actorId: user.id, action: 'auth.password_setup', req });
      });
      user.sessionVersion++;
    }
    const accessToken = await issueTokens(user, res);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit(prisma, { actorId: user.id, action: 'auth.login', req });
    res.json({ accessToken, user: publicUser(user) });
  }),
);

// Rotating refresh tokens with reuse detection
router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[COOKIE] as string | undefined;
    if (typeof raw !== 'string' || raw.length !== 64) throw unauthorized('No refresh token');

    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } });
    if (!stored) throw unauthorized('Invalid refresh token');

    if (stored.expiresAt <= new Date()) throw unauthorized('Refresh token expired');
    if (stored.revokedAt) {
      // A revoked token was presented again: assume theft, kill every session of this user.
      await prisma.$transaction(async tx => {
        await tx.user.update({ where: { id: stored.userId }, data: { sessionVersion: { increment: 1 } } });
        await tx.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } });
        await audit(tx, { actorId: stored.userId, action: 'auth.refresh_reuse_detected', req });
      });
      throw unauthorized('Session revoked, please sign in again');
    }

    const user = await prisma.user.findUnique({ where: { id: stored.userId } });
    if (!user || user.temporaryUntil || user.status !== 'ACTIVE') throw unauthorized('Account is not active');

    const accessToken = await issueTokens(user, res, stored.id);
    res.json({ accessToken, user: publicUser(user) });
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[COOKIE] as string | undefined;
    if (typeof raw === 'string' && raw.length === 64) {
      await prisma.$transaction(async tx => {
        const where = { tokenHash: sha256(raw) };
        const changed = await tx.refreshToken.updateMany({ where: { ...where, revokedAt: null }, data: { revokedAt: new Date() } });
        if (changed.count) {
          const token = await tx.refreshToken.findUniqueOrThrow({ where });
          await audit(tx, { actorId: token.userId, action: 'auth.logout', req });
        }
      });
    }
    res.clearCookie(COOKIE, { path: '/api/v1/auth' });
    res.status(204).end();
  }),
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { student: true, staff: true },
    });
    if (!user) throw unauthorized();
    res.json({ ...publicUser(user), student: user.student, staff: user.staff });
  }),
);

export default router;
