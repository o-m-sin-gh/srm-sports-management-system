import type { NotificationType } from '@prisma/client';
import { enqueue } from './mail';
import type { Db } from './db';

export async function notifyMany(
  db: Db,
  userIds: string[],
  n: { type: NotificationType; title: string; body: string; link?: string },
) {
  if (!userIds.length) return;
  await db.notification.createMany({ data: userIds.map((userId) => ({ userId, ...n })) });
  await enqueue(db, userIds, n.type);
}
