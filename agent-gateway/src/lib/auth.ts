import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";

import { prisma } from "@/lib/db";

/**
 * NextAuth.js v5 configuration.
 *
 * Strategy: Credentials provider + JWT sessions, no PrismaAdapter.
 * The Credentials provider is incompatible with DB sessions (Credentials
 * users have nothing to "link" against), so v5 forces JWT in that mode.
 * Going adapter-less keeps the auth bundle small and avoids migrating
 * adapter migrations on every NextAuth/Prisma minor release.
 *
 * Module augmentations on `next-auth` (Session + User) keep the role
 * strictly typed across our codebase. We deliberately do NOT augment
 * `next-auth/jwt` — module resolution differs across v5 sub-releases
 * (TS2664 "module not found"), so we type `token.role` inline in the
 * callbacks instead, against a shared local `Role` literal type.
 */

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: "admin" | "developer" | "support";
    } & DefaultSession["user"];
  }

  interface User {
    role: "admin" | "developer" | "support";
  }
}

export type Role = "admin" | "developer" | "support";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  // Required for self-hosted deployments so Auth.js doesn't reject our host.
  trustHost: true,
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(raw) {
        // Zod first: rejects invalid payloads without touching the DB.
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) return null;
        if (!user.isActive) return null;

        const passwordOk = await bcrypt.compare(password, user.passwordHash);
        if (!passwordOk) return null;

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      // On first sign-in, `user` is populated by the provider.
      if (user) {
        token.sub = user.id;
        // Inline cast — avoids `declare module "next-auth/jwt"` which TS
        // can't resolve cleanly in every v5 minor release.
        (token as Record<string, unknown>).role = user.role;
      }
      return token;
    },
    async session({ session, token }) {
      // Mirror JWT claims onto the session — keeps RBAC guards trivial:
      // session.user.role drives `requireRole(...)` in src/lib/auth-guards.
      if (token.sub) session.user.id = token.sub;
      const role = (token as Record<string, unknown>).role;
      if (typeof role === "string") {
        session.user.role = role as Role;
      }
      return session;
    },
  },
});
