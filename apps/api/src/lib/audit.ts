import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import type { Db } from './db';

interface AuditInput {
  actorId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Prisma.InputJsonValue;
  req?: Request;
}

export async function audit(db: Db, a: AuditInput) {
  await db.auditLog.create({
    data: {
      actorId: a.actorId ?? a.req?.user?.id ?? null,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      metadata: a.metadata,
      ip: a.req?.ip,
      userAgent: a.req?.headers['user-agent']?.slice(0, 255),
    },
  });
}
