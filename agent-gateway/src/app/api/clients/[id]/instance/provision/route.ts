import { NextRequest, NextResponse } from "next/server";

import { dockerErrorResponse } from "@/lib/docker-error-response";
import { requireSession } from "@/lib/auth-guards";
import { dockerManager } from "@/lib/docker";
import {
  provisionInstanceSchema,
  uuidParam,
} from "@/lib/validation/instances";

// =============================================================
// POST /api/clients/[id]/instance/provision  (T4.5)
//
// Body: provisionInstanceSchema (all fields optional — sensible
// defaults: openrouter + llama-3.1-8b-instruct:free + latest tag).
// Status: 201 (created) / 400 (invalid id or body) / 404 (client
// missing) / 409 (client already has a non-destroyed instance)
// / 503 (port pool exhausted or Docker unreachable) / 502
// (network error) / 500 (UNKNOWN).
// =============================================================

export async function POST(
  request: NextRequest,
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

  let raw: unknown = {};
  try {
    raw = await request.json();
  } catch {
    // Empty body is allowed — defaults from the Zod schema apply.
  }
  const parsedBody = provisionInstanceSchema.safeParse(raw);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error: "Invalid provision payload",
        code: "VALIDATION",
        details: parsedBody.error.flatten(),
      },
      { status: 400 },
    );
  }

  try {
    const instance = await dockerManager.createInstance({
      clientId: parsedId.data.id,
      modelProvider: parsedBody.data.modelProvider,
      modelName: parsedBody.data.modelName,
      imageTag: parsedBody.data.imageTag,
      metadata: parsedBody.data.metadata,
    });
    return NextResponse.json(instance, { status: 201 });
  } catch (err) {
    return dockerErrorResponse(err);
  }
}
