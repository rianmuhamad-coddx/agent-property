import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import { uuidParam } from "@/lib/validation/clients";
import {
  assignSkillBodySchema,
  listSkillsQuerySchemaForClient,
} from "@/lib/validation/skills";

// =============================================================
// POST /api/clients/[id]/skills  (T8.6 — assign)
// GET  /api/clients/[id]/skills  (T8.8 — list)
//
// Assignment is gated on:
//   - Client exists (404 if not)
//   - Skill exists (404 if not)
//   - Assignment not already active (409 if so)
// `(clientId, skillId)` is `@@unique` on `client_skills` — re-active
// an inactive assignment by setting isActive=true again (admin path
// for "previously archived then re-enabled"; Phase 14 will formalize
// this lifecycle).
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

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid JSON", code: "VALIDATION" },
      { status: 400 },
    );
  }
  const parsedBody = assignSkillBodySchema.safeParse(raw);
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
  const { skillId, config } = parsedBody.data;

  // Existence pre-checks — gives clean 404 instead of bubbling
  // Prisma P2003 / P2025 errors to the caller.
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
  const skill = await prisma.skill.findUnique({
    where: { id: skillId },
    select: { id: true },
  });
  if (!skill) {
    return NextResponse.json(
      { error: "Skill not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  // Pre-check existing assignment to surface a useful error.
  const existing = await prisma.clientSkill.findUnique({
    where: {
      clientId_skillId: {
        clientId: parsedId.data.id,
        skillId,
      },
    },
  });
  if (existing && existing.isActive) {
    return NextResponse.json(
      {
        error: "Skill already assigned to this client",
        code: "ALREADY_ASSIGNED",
      },
      { status: 409 },
    );
  }

  try {
    // If the assignment was previously inactive (operator "rolled
    // back" an unassign), re-activate it with the new config rather
    // than creating a duplicate row that would P2002.
    if (existing && !existing.isActive) {
      const reactivated = await prisma.clientSkill.update({
        where: { id: existing.id },
        data: {
          isActive: true,
          assignedAt: new Date(),
          config: (config ?? {}) as Prisma.InputJsonValue,
        },
      });
      return NextResponse.json(reactivated, { status: 200 });
    }

    const created = await prisma.clientSkill.create({
      data: {
        clientId: parsedId.data.id,
        skillId,
        isActive: true,
        config: (config ?? {}) as Prisma.InputJsonValue,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      // Race: another worker just inserted the assignment.
      return NextResponse.json(
        {
          error: "Skill already assigned to this client",
          code: "ALREADY_ASSIGNED",
        },
        { status: 409 },
      );
    }
    throw err;
  }
}

export async function GET(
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

  const parsedQuery = listSkillsQuerySchemaForClient.safeParse(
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
  const { includeInactive } = parsedQuery.data;

  const assignments = await prisma.clientSkill.findMany({
    where: {
      clientId: parsedId.data.id,
      ...(includeInactive ? {} : { isActive: true }),
    },
    orderBy: { assignedAt: "desc" },
    include: {
      skill: {
        select: {
          id: true,
          name: true,
          version: true,
          displayName: true,
          description: true,
          industry: true,
          category: true,
          isPublished: true,
        },
      },
    },
  });

  return NextResponse.json({ assignments });
}
