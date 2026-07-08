import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import {
  createClientSchema,
  listClientsQuerySchema,
} from "@/lib/validation/clients";

/**
 * GET /api/clients — list clients (T3.1)
 *
 * Query params (all optional except via defaults):
 *   ?limit   (1-200, default 50)
 *   ?offset  (>= 0,    default 0)
 *   ?search  (matches name / slug / contact_name, case-insensitive)
 *   ?industry (exact match)
 *   ?tier     (basic | pro | enterprise)
 *   ?status   (active | inactive | suspended | archived)
 *
 * When `status` is omitted, archived rows are filtered out so the dashboard
 * defaults to the live subset. Pass `?status=archived` (or include with
 * `?status=active` then add a TODO) to surface archived rows.
 *
 * Auth: any authenticated dashboard user (admin / developer / support).
 * Status: 200 with paginated body, 400 if query is malformed.
 */
export async function GET(request: NextRequest) {
  await requireSession();

  const url = new URL(request.url);
  const rawQuery: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    rawQuery[k] = v;
  });

  const parsedQuery = listClientsQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        code: "VALIDATION",
        details: parsedQuery.error.flatten(),
      },
      { status: 400 },
    );
  }
  const { limit, offset, search, industry, tier, status } = parsedQuery.data;

  const where: Prisma.ClientWhereInput = {};
  if (status) {
    where.status = status;
  } else {
    where.status = { not: "archived" };
  }
  if (industry) where.industry = industry;
  if (tier) where.tier = tier;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { slug: { contains: search, mode: "insensitive" } },
      { contactName: { contains: search, mode: "insensitive" } },
    ];
  }

  const [clients, total] = await Promise.all([
    prisma.client.findMany({
      where,
      take: limit,
      skip: offset,
      orderBy: { createdAt: "desc" },
      include: {
        instances: {
          select: {
            id: true,
            status: true,
            port: true,
            containerName: true,
          },
        },
      },
    }),
    prisma.client.count({ where }),
  ]);

  return NextResponse.json({
    clients,
    pagination: {
      limit,
      offset,
      total,
      hasMore: offset + clients.length < total,
    },
  });
}

/**
 * POST /api/clients — create a new client (T3.2)
 *
 * Body: see createClientSchema in src/lib/validation/clients.ts.
 *
 * Status code: 201 with created record, 400 if body invalid,
 *              409 if a client with the same slug already exists.
 *
 * Note: we pre-check slug uniqueness instead of bubbling Prisma's
 * P2002 (unique violation) up. The pre-check has a tiny TOCTOU window
 * (a second POST with the same slug could pass the SELECT and then
 * fail at the INSERT) — the P2002 catch below is the second line of
 * defense so the route stays correct under concurrent creates.
 */
export async function POST(request: NextRequest) {
  await requireSession();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body", code: "INVALID_JSON" },
      { status: 400 },
    );
  }

  const parsed = createClientSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid client payload",
        code: "VALIDATION",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }
  const data = parsed.data;

  const existing = await prisma.client.findUnique({
    where: { slug: data.slug },
  });
  if (existing) {
    return NextResponse.json(
      {
        error: `A client with slug '${data.slug}' already exists`,
        code: "SLUG_TAKEN",
      },
      { status: 409 },
    );
  }

  try {
    const created = await prisma.client.create({
      data: {
        name: data.name,
        slug: data.slug,
        industry: data.industry,
        tier: data.tier,
        status: "active",
        contactName: data.contactName ?? null,
        contactEmail: data.contactEmail ?? null,
        contactPhone: data.contactPhone ?? null,
        timezone: data.timezone ?? null,
        // Cast to Prisma's recursive JSON-compatible type. The Zod parse
        // result is `Record<string, unknown> | undefined`, which is wider
        // than Prisma's `InputJsonValue` (string | number | boolean | object
        // | array | null). Run-time data is JSON-serializable in practice;
        // the cast is purely a type-system bridge.
        metadata: (data.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    // Race-condition backstop: catch P2002 if two creates with the same
    // slug landed concurrently.
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: `A client with slug '${data.slug}' already exists`,
          code: "SLUG_TAKEN",
        },
        { status: 409 },
      );
    }
    throw err;
  }
}
