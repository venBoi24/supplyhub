import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv } from "@/lib/config/env";

const globalForPrisma = globalThis as typeof globalThis & {
  __supplyhubPrisma?: PrismaClient;
};

let prismaClient: PrismaClient | undefined;

export function getDatabase(): PrismaClient {
  if (prismaClient) {
    return prismaClient;
  }

  prismaClient =
    globalForPrisma.__supplyhubPrisma ??
    new PrismaClient({
      adapter: new PrismaPg({
        connectionString: getServerEnv().DATABASE_URL,
        // Keep a single shared client and a small pool to avoid exhausting Supabase's
        // connection limit across Next.js route workers.
        max: process.env.NODE_ENV === "production" ? 5 : 1,
      }),
      log: ["error"],
    });

  globalForPrisma.__supplyhubPrisma = prismaClient;

  return prismaClient;
}
