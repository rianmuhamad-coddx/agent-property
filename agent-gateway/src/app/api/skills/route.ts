import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import {
  createSkillSchema,
  listSkillsQuerySchema,
} from "@/lib/validation/skills";

// =============================================================
// GET /api/skills  (T8.1) + POST /api/skills  (T8.2)
//
// Both endpoints are dashboard reads/writes — `requireSession()`
// per rule #6 / #26. The list endpoint paginates with the +1/hasMore
// trick from Phase 7. The create endpoint enforces the natural key
// via the Zod regex AND (defensively) catches Prisma P2002 on the
// `@@unique([name, version])` constraint in case of a TOCTOU race on
// the same second.
// =============================================================

export async function GET(request: NextRequest) {
  await requireSession();

  const parsed = listSkillsQuerySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid query",
        code: "VALIDATION",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }
  const { category, industry, isPublished, search, limit, offset } =
    parsed.data;

  // search: simple case-insensitive LIKE on `name`/`displayName`.
  // Phase 11 adds an indexed GIN/tsvector search here.
  const skills = await prisma.skill.findMany({
    where: {
      ...(category ? { category } : {}),
      ...(industry ? { industry } : {}),
      ...(isPublished !== undefined ? { isPublished } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { displayName: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ isPublished: "desc" }, { displayName: "asc" }],
    take: limit + 1,
    skip: offset,
  });

  const hasMore = skills.length > limit;
  const result = hasMore ? skills.slice(0, limit) : skills;

  return NextResponse.json({
    skills: result,
    pagination: { limit, offset, hasMore },
  });
}

export async function POST(request: NextRequest) {
  await requireSession();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid JSON", code: "VALIDATION" },
      { status: 400 },
    );
  }
  const parsed = createSkillSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid payload",
        code: "VALIDATION",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }
  const data = parsed.data;

  try {
    const created = await prisma.skill.create({
      data: {
        name: data.name,
        version: data.version,
        displayName: data.displayName,
        description: data.description,
        industry: data.industry ?? null,
        category: data.category,
        skillMd: data.skillMd,
        referenceFiles: data.referenceFiles as unknown as Prisma.InputJsonValue,
        scriptFiles: data.scriptFiles as unknown as Prisma.InputJsonValue,
        license: data.license ?? null,
        compatibility: data.compatibility ?? null,
        changelog: data.changelog ?? null,
        isPublished: data.isPublished,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      // `@@unique([name, version])` collision — TOCTOU race on the
      // same `(name, version)` pair. Map to a structured 409.
      return NextResponse.json(
        {
          error: `Skill "${data.name}@${data.version}" already exists`,
          code: "DUPLICATE_SKILL",
        },
        { status: 409 },
      );
    }
    throw err;
  }
}
