/**
 * NextAuth.js v5 catch-all route. Every `/api/auth/*` request — sign-in,
 * sign-out, callback, session, csrf, providers — funnels through here.
 *
 * Plus the route shape: NextAuth v5 returns a unified `handlers` object
 * containing GET + POST. We re-export them so Next.js wires them up.
 *
 *   curl http://localhost:3000/api/auth/providers
 *     → ["credentials", …]   (POST after signin)
 */

import { handlers } from "@/lib/auth";

export const { GET, POST } = handlers;
