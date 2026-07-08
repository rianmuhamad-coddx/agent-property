// Prisma 7.x configuration.
//
// In Prisma 7 the `datasource.url` line was removed from `schema.prisma` and
// moved here. The Prisma CLI auto-loads this file when present.
//
// Why this exists
// ----------------
// `prisma validate`, `prisma generate` and `prisma db push` all read
// `DATABASE_URL` via this file. `.env` is loaded automatically by Prisma's
// own dotenv loader (we keep `dotenv` installed as a dev-dep so future
// scripts that need access outside Prisma's runtime also see the same env).
//
// MIGRATION_PATH is left empty here because Phase 1 has not run
// `prisma migrate dev` yet (docker-compose postgres is unavailable in the
// current environment). Once Docker is up, switch to:
//   "migrations": {
//     "path": "prisma/migrations",
//     "seed": "tsx prisma/seed.ts"
//   }
// and run `prisma migrate dev --name init` to produce the baseline migration.

import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
