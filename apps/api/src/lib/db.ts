import type { Prisma, PrismaClient } from '@prisma/client';
// Either the root client or a transaction client
export type Db = PrismaClient | Prisma.TransactionClient;
