import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge middleware for `/dashboard/*` + `/api/*`.
 *
 * Two responsibilities, layered:
 *   1. (Dashboard only) If the Auth.js session cookie is missing,
 *      redirect to /login. The full JWT signature verification +
 *      session hydration happens server-side in
 *      src/app/dashboard/layout.tsx via `requireSession()` (which
 *      calls Auth.js's `auth()` and Prisma only in the Node
 *      runtime — not allowed in Edge).
 *   2. (All matched paths) Phase 13 request correlation: extract
 *      or generate an `X-Request-Id` and pass it downstream as a
 *      request header. The first Node-runtime route handler reads
 *      it from `request.headers.get("x-request-id")` and
 *      initializes an `AsyncLocalStorage` frame via
 *      `withRequestContext(...)` so every log line in the request
 *      scope carries the same id. The response also has the header
 *      so the operator can correlate browser DevTools → logs.
 *
 * The middleware does NOT call `withRequestContext` itself — that
 * is a Node-runtime API (`node:async_hooks` is not available in
 * Edge). It only sets the header; the route handler initializes
 * the frame.
 */

const SESSION_COOKIE_NAMES = [
  // Dev default (`url` is http://localhost, so Auth.js picks the unprefixed name).
  "authjs.session-token",
  // Production / HTTPS deployments: Auth.js uses the __Secure- prefix.
  "__Secure-authjs.session-token",
];

const REQUEST_ID_HEADER = "x-request-id";

function getOrCreateRequestId(request: NextRequest): string {
  const incoming = request.headers.get(REQUEST_ID_HEADER);
  if (incoming && incoming.length <= 128) return incoming;
  return crypto.randomUUID();
}

export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const requestId = getOrCreateRequestId(request);

  // Dashboard auth gate — unchanged from pre-Phase 13. Only runs
  // for `/dashboard/*` because the matcher splits dashboard vs api
  // branches via the `path.startsWith` check below.
  if (path.startsWith("/dashboard")) {
    const hasSession = SESSION_COOKIE_NAMES.some((name) =>
      request.cookies.get(name),
    );
    if (!hasSession) {
      const url = new URL("/login", request.url);
      if (path !== "/login") {
        url.searchParams.set("from", path);
      }
      return NextResponse.redirect(url);
    }
  }

  // Pass the request id downstream + stamp it on the response so
  // the operator can correlate. We forward it as a request header
  // because route handlers read `request.headers.get(...)`.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  // Run for dashboard (auth gate) and api/* (request id propagation
  // + future per-route rate-limits). Excludes static assets (`_next/*`,
  // images, favicon) so the Edge runtime cost stays low.
  matcher: ["/dashboard/:path*", "/api/((?!_next/).*)"],
};
