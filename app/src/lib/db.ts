import { PrismaClient } from '@prisma/client';

const g = globalThis as unknown as { prisma?: PrismaClient };

function createClient(): PrismaClient {
  const client = new PrismaClient({
    log: process.env.APP_ENV === 'production' ? ['error'] : ['warn', 'error'],
  });
  // A signed visit is part of the medical record: it is corrected by adding an
  // addendum, never by editing or deleting it. (Database triggers would be
  // stronger but need privileges shared hosting often withholds.)
  client.$use(async (params, next) => {
    if (
      params.model === 'EmrEncounter' &&
      ['update', 'updateMany', 'upsert', 'delete', 'deleteMany'].includes(params.action)
    ) {
      throw new Error('Visits are part of the medical record and cannot be edited or deleted — add an addendum instead.');
    }
    return next(params);
  });
  return client;
}

export const prisma = g.prisma ?? createClient();

if (process.env.APP_ENV !== 'production') g.prisma = prisma;
