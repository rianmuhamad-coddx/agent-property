import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import {
  clientKeyIdParam,
  updateApiKeySchema,
} from "@/lib/validation/api-keys";

// =============================================================
// PATCH /api/clients/[id]/keys/[keyId]  (Phase 12 T12.3)
//
// Updates mutable fields on a single API key row. Operators can:
//   - rename (`name`)
//   - change scopes / rate-limit
//   - soft-revoke (`isActive: false` — preferred over DELETE so
//     the audit row stays and `lastUsedAt` / createdAt remain
//     queryable for support diagnostics)
//   - set / clear `expiresAt` (`null` to clear)
//
// The `where` predicate `{ id: keyId, clientId: id }` is the
// security boundary — an operator with a valid session for one
// client cannot mutate another client's keys. 404 if the row
// doesn't exist OR if the row belongs to a different client
// (the latter is reported as 404 to avoid leaking key
// existence to cross-tenant probes).
//
// 400 on validation failure (incl. empty-patch refine). 404 if
// no matching row. 200 on success.
// =============================================================

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; keyId: string }> },
) {
  await requireSession();

  const { id, keyId } = await params;
  const parsedId = clientKeyIdParam.safeParse({ id, keyId });
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body", code: "INVALID_JSON" },
      { status: 400 },
    );
  }
  const parsedBody = updateApiKeySchema.safeParse(raw);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error: "Invalid update payload",
        code: "VALIDATION",
        details: parsedBody.error.flatten(),
      },
      { status: 400 },
    );
  }

  const data: {
    name?: string;
    scopes?: string[];
    rateLimitRpm?: number;
    isActive?: boolean;
    expiresAt?: Date | null;
  } = {};
  if (parsedBody.data.name !== undefined) data.name = parsedBody.data.name;
  if (parsedBody.data.scopes !== undefined)
    data.scopes = parsedBody.data.scopes;
  if (parsedBody.data.rateLimitRpm !== undefined)
    data.rateLimitRpm = parsedBody.data.rateLimitRpm;
  if (parsedBody.data.isActive !== undefined)
    data.isActive = parsedBody.data.isActive;
  if (parsedBody.data.expiresAt !== undefined) {
    data.expiresAt = parsedBody.data.expiresAt
      ? new Date(parsedBody.data.expiresAt)
      : null;
  }

  try {
    const updated = await prisma.apiKey.update({
      where: {
        id: parsedId.data.keyId,
        clientId: parsedId.data.id, // tenant boundary — see file header
      },
      data: {
        ...data,
        ...(data.scopes
          ? { scopes: data.scopes as unknown as Prisma.InputJsonValue }
          : {}),
      },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        scopes: true,
        rateLimitRpm: true,
        isActive: true,
        expiresAt: true,
        lastUsedAt: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      ...updated,
      scopes: updated.scopes as string[],
      expiresAt: updated.expiresAt ? updated.expiresAt.toISOString() : null,
      lastUsedAt: updated.lastUsedAt ? updated.lastUsedAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
    });
  } catch (err) {
    // Prisma P2025 = record not found OR the cross-client where
    // matched zero rows (tenant-isolation probe). Both surface as
    // 404 — never leak the existence of other tenants' keys.
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: string }).code === "P2025"
    ) {
      return NextResponse.json(
        { error: "API key not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }
    throw err;
  }
}

// =============================================================
// DELETE /api/clients/[id]/keys/[keyId]  (Phase 12 T12.4)
//
// Hard-deletes the api_keys row. The operator should prefer
// PATCH { isActive: false } (soft revoke) unless they're sure
// they want the audit row gone — PATCH preserves `lastUsedAt` /
// createdAt for support diagnostics. DELETE removes everything.
//
// Same tenant-isolation predicate as PATCH: an operator with a
// valid session for one client cannot delete another client's
// keys. 204 No Content on success; 404 if no matching row.
// =============================================================

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; keyId: string }> },
) {
  await requireSession();

  const { id, keyId } = await params;
  const parsedId = clientKeyIdParam.safeParse({ id, keyId });
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  try {
    await prisma.apiKey.delete({
      where: {
        id: parsedId.data.keyId,
        clientId: parsedId.data.id,
      },
    });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: string }).code === "P2025"
    ) {
      return NextResponse.json(
        { error: "API key not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }
    throw err;
  }
}
