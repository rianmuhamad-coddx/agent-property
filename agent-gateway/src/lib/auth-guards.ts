import { redirect } from "next/navigation";

import { auth, type Role } from "@/lib/auth";

// Re-export the canonical `Role` type for backward compatibility — any
// consumer that imports `Role` from this module still works, and now
// there is exactly ONE source of truth (src/lib/auth.ts) for the role
// literal set. Adds new roles (e.g. "viewer") in auth.ts once and every
// downstream RBAC helper picks it up.
export type { Role };

/**
 * Server-side guard for server components that require an authenticated
 * session. Redirects to `/login` (preserving the original path via the
 * `from` query param set by middleware) when no session is present.
 *
 * Why two-layer validation:
 *   - Middleware (src/middleware.ts) does a cheap cookie-presence check
 *     before the page renders. Edge-safe.
 *   - This call is the second line of defense, run inside the Node
 *     runtime where Auth.js does full JWT signature verification +
 *     session hydration.
 */
export async function requireSession() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }
  return session;
}

/**
 * Require session AND a user role in the `allowed` list. Redirects to
 * /login when no session, or to /dashboard?error=forbidden otherwise.
 *
 * Use this in admin-only or developer-only pages (e.g. settings, API
 * key management). For ordinary dashboard pages, `requireSession()` is
 * enough.
 */
export async function requireRole(allowed: Role[]) {
  const session = await requireSession();
  if (!allowed.includes(session.user.role)) {
    redirect("/dashboard?error=forbidden");
  }
  return session;
}

/** Convenience constant: every authenticated role passes. */
export const anyRole: Role[] = ["admin", "developer", "support"];
