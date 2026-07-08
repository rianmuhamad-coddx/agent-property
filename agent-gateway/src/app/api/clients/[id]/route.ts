import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import {
  updateClientSchema,
  uuidParam,
} from "@/lib/validation/clients";

// =============================================================
// GET /api/clients/[id]  (T3.3)
// -------------------------------------------------------------
// Path: /api/clients/[id]
// Response shape: { id, name, slug, ..., instance summary, count fields }
// Status: 200 / 400 (bad id) / 404 (missing)
// =============================================================

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsed = uuidParam.safeParse({ id });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  const client = await prisma.client.findUnique({
    where: { id: parsed.data.id },
    include: {
      instances: {
        select: {
          id: true,
          status: true,
          port: true,
          containerName: true,
          imageTag: true,
          lastHealthCheck: true,
        },
      },
      _count: {
        select: { apiKeys: true, conversations: true, usageLogs: true },
      },
    },
  });

  if (!client) {
    return NextResponse.json(
      { error: "Client not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  // Flatten _count into top-level fields + drop the under-the-hood block.
  const { _count, instances, ...rest } = client;
  return NextResponse.json({
    ...rest,
    instances,
    apiKeyCount: _count.apiKeys,
    conversationCount: _count.conversations,
    usageLogCount: _count.usageLogs,
  });
}

// =============================================================
// PATCH /api/clients/[id]  (T3.4)
// -------------------------------------------------------------
// Path: /api/clients/[id]
// Body: any subset of updateClientSchema fields (slug is immutable).
// Status: 200 / 400 / 404
// =============================================================

export async function PATCH(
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

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body", code: "INVALID_JSON" },
      { status: 400 },
    );
  }

  const parsedBody = updateClientSchema.safeParse(raw);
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

  // We use a where:{id} lookup first so we can return a clean 404 instead
  // of bubbling Prisma P2025 ("record not found") to the caller.
  const existing = await prisma.client.findUnique({
    where: { id: parsedId.data.id },
  });
  if (!existing) {
    return NextResponse.json(
      { error: "Client not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  // Type-narrow the parsed body so Prisma receives the right payload shape.
  // Spread first, then override ONLY the metadata field with a cast — this
  // bridges `Record<string, unknown>` (Zod's default for `z.record`) into
  // Prisma's `InputJsonValue` while leaving the other columns type-narrowed.
  const data: Prisma.ClientUpdateInput = {
    ...parsedBody.data,
    metadata: parsedBody.data.metadata as Prisma.InputJsonValue | undefined,
  };

  const updated = await prisma.client.update({
    where: { id: parsedId.data.id },
    data,
  });

  return NextResponse.json(updated);
}

// =============================================================
// DELETE /api/clients/[id]  (T3.5)
// -------------------------------------------------------------
// Soft-archive: sets status='archived'. Never hard-deletes.
// Idempotent for already-archived rows.
// Associated HermesInstance is left untouched — Phase 4 will surface
// a separate "destroy container" endpoint for clean teardown.
// Status: 200 / 400 / 404
// =============================================================

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsed = uuidParam.safeParse({ id });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  const existing = await prisma.client.findUnique({
    where: { id: parsed.data.id },
  });
  if (!existing) {
    return NextResponse.json(
      { error: "Client not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  if (existing.status === "archived") {
    return NextResponse.json({
      id: parsed.data.id,
      archived: true,
      alreadyArchived: true,
    });
  }

  await prisma.client.update({
    where: { id: parsed.data.id },
    data: { status: "archived" },
  });

  return NextResponse.json({
    id: parsed.data.id,
    archived: true,
    alreadyArchived: false,
  });
}
