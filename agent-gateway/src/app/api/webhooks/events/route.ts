import { NextRequest, NextResponse } from "next/server";

import { listWebhookEvents } from "@/lib/webhook-events";
import { listWebhookEventsQuerySchema } from "@/lib/validation/webhook-events";

// =============================================================
// GET /api/webhooks/events  (Phase 14)
//
// Admin-only listing of webhook event metadata. The projection
// NEVER includes `payload` (the raw webhook body, possibly with
// PII) — operators inspect payloads via a future
// GET /api/webhooks/events/[id] with its own role check.
//
// Filters: clientId, eventType, processed, errorCode, from/to, limit, offset.
// Auth: requireRole(["admin"]) — non-admin operators get redirected
//       to /dashboard?error=forbidden. The requireRole helper is
//       for server components; for API routes we use the same
//       auth() call directly to keep the contract as a 403 JSON
//       response (not a redirect).
// =============================================================

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  // We can't use requireRole() here because it's designed for
  // server components (it calls redirect()). For an API route we
  // need a 403 JSON response, not a redirect. Use the same auth()
  // primitive + a manual role check.
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: "Unauthorized", code: "AUTH" },
      { status: 401 },
    );
  }
  if (session.user.role !== "admin") {
    return NextResponse.json(
      {
        error: "Forbidden — admin role required",
        code: "FORBIDDEN",
        detail: { requiredRole: "admin", actualRole: session.user.role },
      },
      { status: 403 },
    );
  }

  const parsed = listWebhookEventsQuerySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid query",
        code: "VALIDATION",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const result = await listWebhookEvents(parsed.data);

  // Serialize Date → ISO for JSON safety.
  return NextResponse.json({
    events: result.rows.map((r) => ({
      id: r.id,
      clientId: r.clientId,
      instanceId: r.instanceId,
      eventType: r.eventType,
      signatureValid: r.signatureValid,
      processed: r.processed,
      attempts: r.attempts,
      nextRetryAt: r.nextRetryAt ? r.nextRetryAt.toISOString() : null,
      errorCode: r.errorCode,
      receivedAt: r.receivedAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
    })),
    pagination: result.pagination,
  });
}
