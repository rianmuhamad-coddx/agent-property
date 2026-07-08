import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { dockerManager } from "@/lib/docker";
import { dockerErrorResponse } from "@/lib/docker-error-response";
import { uuidParam } from "@/lib/validation/instances";

// =============================================================
// POST /api/clients/[id]/instance/stop  (T4.7)
//
// Idempotent: Docker returns 304 on already-stopped, 404 on
// already-gone — we swallow both and return 200 with the row
// normalized to status='stopped'. Body is ignored.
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
    const instance = await dockerManager.stopInstance(parsedId.data.id);
    return NextResponse.json(instance);
  } catch (err) {
    return dockerErrorResponse(err);
  }
}
