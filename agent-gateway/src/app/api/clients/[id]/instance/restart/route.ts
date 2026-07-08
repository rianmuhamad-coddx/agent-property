import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { dockerManager } from "@/lib/docker";
import { dockerErrorResponse } from "@/lib/docker-error-response";
import { uuidParam } from "@/lib/validation/instances";

// =============================================================
// POST /api/clients/[id]/instance/restart  (T4.8)
//
// Body is ignored. Status: 200 / 400 / 404 / 409 (instance not
// yet provisioned) / 503 / 502 / 500.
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
    const instance = await dockerManager.restartInstance(parsedId.data.id);
    return NextResponse.json(instance);
  } catch (err) {
    return dockerErrorResponse(err);
  }
}
