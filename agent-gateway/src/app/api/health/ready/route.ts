import { stat } from "node:fs/promises";

import { NextResponse, type NextRequest } from "next/server";
import { createConnection } from "node:net";

import { withMetrics } from "@/instrumentation";
import { prisma } from "@/lib/db";
import { withRequestContext } from "@/lib/request-context";

// =============================================================
// Phase 13 — readiness probe.
//
// Runs three checks in parallel with a 2s per-check timeout:
//   1. Postgres — `prisma.$queryRaw\`SELECT 1\`` (reuses the
//      singleton). On failure, returns 503.
//   2. Redis    — `PING` over a fresh `net.Socket` if `REDIS_URL`
//      is set. We do NOT use the rate-limiter's ioredis singleton
//      because the singleton can be in a "failing-open" state
//      already (Phase 11 rule #57). A fresh socket gives a real
//      "is Redis reachable right now" answer.
//   3. Docker   — `fs.stat(DOCKER_SOCKET)` if `DOCKER_SOCKET` is
//      set. We don't issue a `dockerode.ping()` round-trip because
//      that's expensive (full HTTP exchange). The file-existence
//      check is a lightweight proxy: if the socket vanished the
//      daemon is gone, and a k8s readiness probe should fail.
//
// Returns 200 with all checks green, 503 with per-check details
// otherwise. Body shape:
//   { status: "ok" | "degraded",
//     checks: { postgres: { status, latencyMs, error? },
//               redis:    { status, latencyMs, error? },
//               docker:   { status, latencyMs, error? } } }
// =============================================================

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PER_CHECK_TIMEOUT_MS = 2_000;

type CheckResult = {
  status: "ok" | "down" | "skipped";
  latencyMs: number;
  error?: string;
};

type ReadinessBody = {
  status: "ok" | "degraded";
  checks: {
    postgres: CheckResult;
    redis: CheckResult;
    docker: CheckResult;
  };
};

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function checkPostgres(): Promise<CheckResult> {
  const start = Date.now();
  try {
    await withTimeout(
      prisma.$queryRaw`SELECT 1`,
      PER_CHECK_TIMEOUT_MS,
      "postgres",
    );
    return { status: "ok", latencyMs: Date.now() - start };
  } catch (err) {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkRedis(): Promise<CheckResult> {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return { status: "skipped", latencyMs: 0 };
  const start = Date.now();
  // Lightweight socket-level PING: opens a TCP connection to
  // host:port from the URL, sends RESP `PING\r\n`, reads `+PONG\r\n`,
  // closes. We do NOT use the rate-limiter's ioredis singleton so a
  // transient reconnect storm doesn't suppress the real result.
  // If the URL is `redis://user:pass@host:port/db`, we strip the
  // auth parts here.
  let host = "127.0.0.1";
  let port = 6379;
  try {
    const u = new URL(url);
    host = u.hostname || host;
    port = Number(u.port) || 6379;
  } catch {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      error: "REDIS_URL is not a valid URL",
    };
  }
  return new Promise<CheckResult>((resolve) => {
    const socket = createConnection({ host, port }, () => {
      socket.write("PING\r\n");
    });
    const fail = (err: unknown) => {
      socket.destroy();
      resolve({
        status: "down",
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      });
    };
    const timeout = setTimeout(
      () => fail(new Error("redis ping timeout")),
      PER_CHECK_TIMEOUT_MS,
    );
    socket.once("data", (chunk) => {
      clearTimeout(timeout);
      socket.destroy();
      const text = chunk.toString("utf8");
      if (text.startsWith("+PONG")) {
        resolve({ status: "ok", latencyMs: Date.now() - start });
      } else {
        resolve({
          status: "down",
          latencyMs: Date.now() - start,
          error: `unexpected reply: ${text.slice(0, 64)}`,
        });
      }
    });
    socket.once("error", (err) => {
      clearTimeout(timeout);
      fail(err);
    });
  });
}

async function checkDocker(): Promise<CheckResult> {
  const socketPath = process.env.DOCKER_SOCKET?.trim();
  if (!socketPath) return { status: "skipped", latencyMs: 0 };
  const start = Date.now();
  try {
    const stats = await withTimeout(
      stat(socketPath),
      PER_CHECK_TIMEOUT_MS,
      "docker-socket-stat",
    );
    if (!stats.isSocket()) {
      return {
        status: "down",
        latencyMs: Date.now() - start,
        error: `${socketPath} exists but is not a socket`,
      };
    }
    return { status: "ok", latencyMs: Date.now() - start };
  } catch (err) {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const GET = (request: NextRequest): Promise<Response> =>
  withMetrics(request, () => readinessGet());

async function readinessGet(): Promise<NextResponse> {
  const requestId = crypto.randomUUID();
  return withRequestContext(
    { requestId, method: "GET", path: "/api/health/ready" },
    async () => {
      const [postgres, redis, docker] = await Promise.all([
        checkPostgres(),
        checkRedis(),
        checkDocker(),
      ]);
      const allUp =
        (postgres.status === "ok" || postgres.status === "skipped") &&
        (redis.status === "ok" || redis.status === "skipped") &&
        (docker.status === "ok" || docker.status === "skipped");
      const body: ReadinessBody = {
        status: allUp ? "ok" : "degraded",
        checks: { postgres, redis, docker },
      };
      return NextResponse.json(body, {
        status: allUp ? 200 : 503,
        headers: {
          "cache-control": "no-store",
          "x-request-id": requestId,
        },
      });
    },
  );
}
