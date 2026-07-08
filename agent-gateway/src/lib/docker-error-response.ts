import { NextResponse } from "next/server";

import { DockerManagerError } from "@/lib/docker";

// =============================================================
// Map DockerManager domain errors to HTTP status codes + shape.
// Single source of truth for the API contract on every
// /api/clients/[id]/instance/* route. Lives outside docker.ts so
// Next.js (NextResponse import) doesn't bleed into the docker
// abstraction — docker.ts stays Next.js-free so it can be reused
// by Inngest jobs / cron workers later.
// =============================================================

const STATUS_BY_CODE = {
  INSTANCE_EXISTS: 409,
  INSTANCE_NOT_FOUND: 404,
  INSTANCE_NOT_PROVISIONED: 409,
  CONTAINER_NOT_FOUND: 404,
  PORT_POOL_EXHAUSTED: 503,
  DOCKER_UNAVAILABLE: 503,
  NETWORK_ERROR: 502,
  UNKNOWN: 500,
} satisfies Record<DockerManagerError["code"], number>;

export function dockerErrorResponse(err: unknown): NextResponse {
  if (err instanceof DockerManagerError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: STATUS_BY_CODE[err.code] },
    );
  }
  console.error("docker manager unexpected error", err);
  return NextResponse.json(
    { error: "Internal error", code: "UNKNOWN" },
    { status: 500 },
  );
}
