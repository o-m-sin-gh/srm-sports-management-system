import { createHmac } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { EmailJob } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from './prisma';
import type { Db } from './db';

export const mode = env.MAIL_MODE ?? (env.NODE_ENV === 'development' ? 'preview' : 'off');
export const lifetime = 30 * 60_000;
export function signature(job: EmailJob) {
  return createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(JSON.stringify(['srm-reset-v1', job.id, job.userId, job.version, job.createdAt.getTime()]))
    .digest('hex');
}

export async function enqueue(db: Db, ids: string[], kind: string) {
  if (mode === 'off') return;
  const users = await db.user.findMany({
    where: { id: { in: ids }, status: 'ACTIVE' },
    select: { id: true, sessionVersion: true },
  });
  if (users.length)
    await db.emailJob.createMany({
      data: users.map((u) => ({ userId: u.id, kind, version: u.sessionVersion })),
    });
}

const labels: Record<string, string> = {
  APPLICATION_UPDATE: 'Application update',
  TRAINING_SCHEDULE: 'Training schedule update',
  COMPETITION: 'Competition update',
  RESULT: 'Competition result update',
  CHANGED: 'Your password has changed',
  RESET: 'Reset your password',
};
export type Message = { to: string; subject: string; text: string };
async function deliver(message: Message, id: string) {
  if (mode === 'preview') {
    const folder = join(homedir(), '.srm-sports', 'mail');
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(join(folder, id + '.json'), JSON.stringify(message, null, 2), { mode: 0o600 });
    return;
  }
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json',
      'Idempotency-Key': id,
    },
    body: JSON.stringify({ from: env.MAIL_FROM, ...message }),
  });
  if (!result.ok) throw Error('Email delivery failed');
}

export async function drain(send = deliver) {
  if (mode === 'off') return;
  const jobs = await prisma.emailJob.findMany({
    where: { due: { lte: new Date() } },
    orderBy: { due: 'asc' },
    take: 20,
  });
  for (const job of jobs) {
    // A short lease allows another process to recover work after a crash.
    const claim = await prisma.emailJob.updateMany({
      where: { id: job.id, due: job.due },
      data: { due: new Date(Date.now() + 60000), attempts: { increment: 1 } },
    });
    if (!claim.count) continue;
    const user = await prisma.user.findUnique({ where: { id: job.userId } });
    const reset = job.kind === 'RESET';
    const base = (env.PUBLIC_WEB_URL || 'http://localhost:5173').replace(/\/$/, '');
    if (
      !user ||
      user.status !== 'ACTIVE' ||
      user.sessionVersion !== job.version ||
      Date.now() - job.createdAt.getTime() > (reset ? lifetime : 86400000)
    ) {
      await prisma.emailJob.update({ where: { id: job.id }, data: { due: null } });
      continue;
    }
    const title = labels[job.kind] || 'New notification';
    const text = reset
      ? 'Choose a new SRM Sports password within 30 minutes. If you did not request this, ignore this email.\n\n' +
        base +
        '/reset-password#' +
        job.id +
        '.' +
        signature(job)
      : (job.kind === 'CHANGED'
          ? 'Your SRM Sports password changed. If this was unexpected, contact your department immediately.'
          : title + '. Sign in to SRM Sports to view the details.') +
        '\n\n' +
        base +
        '/login';
    try {
      await send({ to: user.email, subject: 'SRM Sports | ' + title, text }, job.id);
      await prisma.emailJob.update({ where: { id: job.id }, data: { due: null, sentAt: new Date() } });
    } catch {
      console.warn('Email delivery failed', job.id);
      await prisma.emailJob.update({
        where: { id: job.id },
        data: { due: job.attempts >= 4 ? null : new Date(Date.now() + 30000 * 2 ** job.attempts) },
      });
    }
  }
}
export function startMail() {
  if (mode === 'off') {
    console.warn('Email and self-service recovery are disabled');
    return;
  }
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await drain();
    } catch {
      console.warn('Email queue unavailable');
    } finally {
      busy = false;
    }
  }, 3000).unref();
}
