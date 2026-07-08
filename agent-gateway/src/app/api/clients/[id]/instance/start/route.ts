import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { dockerManager } from "@/lib/docker";
import { dockerErrorResponse } from "@/lib/docker-error-response";
import { uuidParam } from "@/lib/validation/instances";

// =============================================================
// POST /api/clients/[id]/instance/start  (T4.6)
//
// Idempotent: calling start on an already-running container
// returns 200 with the row's status='running' (DB-side
// normalization). Body is ignored — this endpoint is action-only.
// =============================================================

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsedId = uuidParam.safeParse({ id });
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  try {
    const instance = await dockerManager.startInstance(parsedId.data.id);
    return NextResponse.json(instance);
  } catch (err) {
    return dockerErrorResponse(err);
  }
}
