import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import { dockerManager, DockerManagerError } from "@/lib/docker";
import { uuidParam } from "@/lib/validation/instances";
import { getInstanceQuerySchema } from "@/lib/validation/instances";

// =============================================================
// GET /api/clients/[id]/instance  (T4.9)
//
// Returns the HermesInstance record for the given client (1:1
// relationship — HermesInstance.clientId is @unique, see
// prisma/schema.prisma). 404 if the client has never been
// provisioned. Optional `?includeLogs=true` short-circuits the
// dashboard's "view logs" affordance without a second round trip.
// =============================================================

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

  const parsedQuery = getInstanceQuerySchema.safeParse(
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

  const instance = await prisma.hermesInstance.findUnique({
    where: { clientId: parsedId.data.id },
  });
  if (!instance) {
    return NextResponse.json(
      { error: "Instance not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  if (parsedQuery.data.includeLogs) {
    try {
      const logs = await dockerManager.getInstanceLogs(
        parsedId.data.id,
        parsedQuery.data.logTail,
      );
      return NextResponse.json({ ...instance, logs });
    } catch (err) {
      // Don't fail the GET if log fetch fails — the instance row is
      // still useful even if the daemon isn't responding.
      if (err instanceof DockerManagerError) {
        return NextResponse.json({ ...instance, logs: null, logError: err.message });
      }
      return NextResponse.json({ ...instance, logs: null });
    }
  }

  return NextResponse.json(instance);
}
