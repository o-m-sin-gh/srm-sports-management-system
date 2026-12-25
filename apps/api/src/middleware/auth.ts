import { prisma } from '../lib/prisma';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { env } from '../config/env';
import { forbidden, unauthorized } from '../lib/errors';

/** Wrap async handlers so rejected promises reach the error middleware (Express 4). */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  let p: jwt.JwtPayload;
  try {
    p = jwt.verify(header.slice(7), env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (typeof p.sub !== 'string' || !p.sub || !p.role || !Number.isInteger(p.version) || !p.exp) throw unauthorized();

  } catch {
    throw unauthorized('Invalid or expired token');
  }
  const current = await prisma.user.findUnique({
    where: { id: p.sub }, select: { role: true, status: true, sessionVersion: true, temporaryUntil: true },
  });
  if (!current || current.status !== 'ACTIVE' || current.temporaryUntil || current.role !== p.role ||
      current.sessionVersion !== p.version) throw unauthorized('Session expired. Sign in again.');
  req.user = { id: p.sub, role: current.role };
  next();
});

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) throw unauthorized();
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };
