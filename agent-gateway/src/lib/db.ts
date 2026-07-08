import { PrismaClient } from "@prisma/client";

/**
 * Prisma client singleton. In development, Next.js HMR can re-evaluate
 * modules, which would create a new PrismaClient on every reload and
 * exhaust the DB connection pool — so we attach to globalThis.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
