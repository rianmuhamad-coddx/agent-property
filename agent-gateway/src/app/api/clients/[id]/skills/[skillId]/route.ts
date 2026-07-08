import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import { clientSkillIdParam } from "@/lib/validation/skills";

// =============================================================
// DELETE /api/clients/[id]/skills/[skillId]  (T8.7 — unassign)
//
// Hard-delete the `client_skills` row matching this
// `(clientId, skillId)`. We INTENTIONALLY delete (not soft-deactivate)
// because the operator action is "remove skill from client" —
// unassigning is not an audit-grade event the way webhook re-deliveries
// are. Soft-delete paths (re-enable later) are available via the
// POST /api/clients/[id]/skills endpoint, which reactivates an
// existing inactive row instead of creating a duplicate (see the
// POST handler in route.ts).
//
// 404 if no row matches.
// =============================================================

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; skillId: string }> },
) {
  await requireSession();

  const { id, skillId } = await params;
  const parsed = clientSkillIdParam.safeParse({ id, skillId });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  try {
    await prisma.clientSkill.delete({
      where: {
        clientId_skillId: {
          clientId: parsed.data.id,
          skillId: parsed.data.skillId,
        },
      },
    });
    return NextResponse.json({ unassigned: true });
  } catch (err) {
    // Prisma P2025 = "Record to delete does not exist"
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: string }).code === "P2025"
    ) {
      return NextResponse.json(
        { error: "Assignment not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }
    throw err;
  }
}
