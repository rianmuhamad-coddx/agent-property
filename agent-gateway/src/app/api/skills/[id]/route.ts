import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import { skillIdParam, updateSkillSchema } from "@/lib/validation/skills";

// =============================================================
// GET /api/skills/[id]  (T8.3)
// PATCH /api/skills/[id] (T8.4 — version bump)
// DELETE /api/skills/[id] (T8.5 — refuse if assigned or soft-archive)
//
// Per SCHEMA.md the Skill → ClientSkill relation is `onDelete: Restrict`,
// meaning hard-delete is impossible while ANY ClientSkill row exists
// (active or historical). Therefore the DELETE endpoint always soft-
// archives (`isPublished = false`). A future force-delete admin
// endpoint could `prisma.clientSkill.deleteMany({ where: { skillId } })`
// first, then hard-delete.
// =============================================================

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsed = skillIdParam.safeParse({ id });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  const skill = await prisma.skill.findUnique({
    where: { id: parsed.data.id },
    include: {
      _count: {
        select: { clientSkills: true },
      },
    },
  });
  if (!skill) {
    return NextResponse.json(
      { error: "Skill not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  const { _count, ...rest } = skill;
  return NextResponse.json({ ...rest, assignmentCount: _count.clientSkills });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsedId = skillIdParam.safeParse({ id });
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
  const parsedBody = updateSkillSchema.safeParse(raw);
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
  const { version, ...rest } = parsedBody.data;

  try {
    const updated = await prisma.skill.update({
      where: { id: parsedId.data.id },
      // Spread `rest` directly — Zod's `.optional()` parses missing fields
      // as `undefined`, and Prisma's update silently skips `undefined`
      // values, so the verbose per-field conditional spread was redundant.
      data: { version, ...rest },
    });
    return NextResponse.json(updated);
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      // `@@unique([name, version])` — the (currentName, newVersion)
      // tuple already exists (probably someone else bumped to the same
      // semver concurrently).
      return NextResponse.json(
        {
          error: `Skill already exists at version ${version}`,
          code: "DUPLICATE_SKILL",
        },
        { status: 409 },
      );
    }
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2025"
    ) {
      // Skill row doesn't exist (concurrent delete).
      return NextResponse.json(
        { error: "Skill not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }
    throw err;
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsed = skillIdParam.safeParse({ id });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  // Count active assignments — surface the assignment count even
  // when we soft-archive so the dashboard can tell the operator.
  const activeAssignments = await prisma.clientSkill.count({
    where: { skillId: parsed.data.id, isActive: true },
  });

  // Soft-archive: set isPublished = false. Schema's `onDelete: Restrict`
  // on Skill→ClientSkill means we cannot hard-delete the Skill while any
  // ClientSkill row exists, so this is the only viable DELETE action.
  try {
    await prisma.skill.update({
      where: { id: parsed.data.id },
      data: { isPublished: false },
    });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2025"
    ) {
      // Skill row doesn't exist (concurrent archive/delete race).
      return NextResponse.json(
        { error: "Skill not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }
    throw err;
  }

  // `softArchived` (not `archived`) — the row still exists; we just bit
  // down `isPublished` to zero. Future force-delete would hard-delete.
  return NextResponse.json({
    softArchived: true,
    activeAssignmentsAtArchive: activeAssignments,
  });
}
