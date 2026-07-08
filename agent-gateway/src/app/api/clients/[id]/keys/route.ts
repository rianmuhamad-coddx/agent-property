import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { requireSession } from "@/lib/auth-guards";
import {
  API_KEY_HASH_ALGO,
  generateApiKey,
} from "@/lib/api-keys";
import { prisma } from "@/lib/db";
import {
  clientIdParam,
  createApiKeySchema,
  listApiKeysQuerySchema,
} from "@/lib/validation/api-keys";

// =============================================================
// POST /api/clients/[id]/keys  (Phase 12 T12.1)
//
// Generates a new API key for the client. The plaintext is returned
// EXACTLY ONCE in the response body — never persisted server-side,
// never logged, never returned again in any subsequent GET/PATCH
// (the schema has no `plaintext` column by design).
//
// The operator MUST copy the key at create-time. Forgetting is
// irreversible; the operator can only generate a new one (and
// revoke the lost one).
//
// Response shape (success): { id, name, keyPrefix, plaintext,
// scopes, rateLimitRpm, isActive, expiresAt, createdAt, hashAlgo }.
// 201 Created. 404 if client missing. 400 on validation failure.
// =============================================================

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsedId = clientIdParam.safeParse({ id });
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
      { error: "invalid JSON", code: "VALIDATION" },
      { status: 400 },
    );
  }
  const parsedBody = createApiKeySchema.safeParse(raw);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error: "Invalid payload",
        code: "VALIDATION",
        details: parsedBody.error.flatten(),
      },
      { status: 400 },
    );
  }
  const { name, scopes, rateLimitRpm, expiresAt } = parsedBody.data;

  const client = await prisma.client.findUnique({
    where: { id: parsedId.data.id },
    select: { id: true },
  });
  if (!client) {
    return NextResponse.json(
      { error: "Client not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  // Generate the plaintext + hash. The plaintext leaves this
  // function ONLY via the response body below; the hash is the
  // only thing persisted.
  const { plaintext, prefix, hash } = generateApiKey();

  const row = await prisma.apiKey.create({
    data: {
      clientId: parsedId.data.id,
      name,
      keyPrefix: prefix,
      keyHash: hash,
      scopes: scopes as unknown as Prisma.InputJsonValue,
      rateLimitRpm,
      isActive: true,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
    },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      scopes: true,
      rateLimitRpm: true,
      isActive: true,
      expiresAt: true,
      createdAt: true,
    },
  });

  // Build the response. `plaintext` is the only place the full key
  // ever appears; the dashboard renders it in a one-time card with
  // a copy-to-clipboard button.
  return NextResponse.json(
    {
      ...row,
      // JSONB → string[] cast: `scopes` was stored as JSONB and
      // Prisma returns `Prisma.JsonValue` which we narrow here.
      scopes: row.scopes as string[],
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      plaintext,
      hashAlgo: API_KEY_HASH_ALGO,
    },
    { status: 201 },
  );
}

// =============================================================
// GET /api/clients/[id]/keys  (Phase 12 T12.2)
//
// Lists keys for a client. The response NEVER includes the hash or
// the plaintext — only `keyPrefix` (first 12 chars) + metadata.
// `includeRevoked=true` includes inactive / expired rows; the
// default is active-only.
//
// Auth: `requireSession()`. Dashboard surface — never Bearer, never
// HMAC (AGENTS.md rule #26).
// =============================================================

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsedId = clientIdParam.safeParse({ id });
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }
  const parsedQuery = listApiKeysQuerySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  if (!parsedQuery.success) {
    return NextResponse.json(
      {
        error: "Invalid query",
        code: "VALIDATION",
        details: parsedQuery.error.flatten(),
      },
      { status: 400 },
    );
  }
  const { includeRevoked } = parsedQuery.data;

  const keys = await prisma.apiKey.findMany({
    where: {
      clientId: parsedId.data.id,
      ...(includeRevoked
        ? {}
        : { isActive: true, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }),
    },
    orderBy: { createdAt: "desc" },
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
    keys: keys.map((k) => ({
      ...k,
      scopes: k.scopes as string[],
      expiresAt: k.expiresAt ? k.expiresAt.toISOString() : null,
      lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
      createdAt: k.createdAt.toISOString(),
      hashAlgo: API_KEY_HASH_ALGO,
    })),
  });
}
