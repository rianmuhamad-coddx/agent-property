import { promises as fs } from "node:fs";
import path from "node:path";
import httpProxy from "http-proxy";

import { prisma } from "@/lib/db";

// =============================================================
// Environment — single source of truth for proxy knobs.
// HERMES_DATA_DIR must match the path used by DockerManager so that
// the per-tenant `config.yaml` (which carries the API_SERVER_KEY the
// container expects on inbound `/v1/chat/completions` traffic) lives
// where both modules look for it.
// =============================================================

const HERMES_DATA_DIR =
  process.env.HERMES_DATA_DIR ?? path.resolve(process.cwd(), "data");
const HERMES_CHAT_PATH = "/v1/chat/completions";
const PROXY_REQUEST_TIMEOUT_MS = Number.parseInt(
  process.env.HERMES_GATEWAY_TIMEOUT_MS ?? "60000",
  10,
);
const CONTAINER_API_PORT = 8642;

// =============================================================
// Domain error thrown by ProxyManager. Route handlers remap
// `code` to an HTTP status via STATUS_FROM_PROXY in the route file.
// =============================================================

export class ProxyError extends Error {
  constructor(
    public readonly code:
      | "CONTAINER_NOT_RUNNING"
      | "CONFIG_NOT_FOUND"
      | "CONFIG_INVALID"
      | "TIMEOUT"
      | "NETWORK_ERROR"
      | "UNKNOWN",
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "ProxyError";
  }
}

// =============================================================
// Public types — slim view of AuthedClient that ProxyManager needs.
// Avoids coupling ProxyManager to the api-key-auth module's full
// AuthedClient shape.
// =============================================================

export type ProxyContext = {
  clientId: string;
  clientSlug: string;
};

// =============================================================
// Legacy http-proxy factory kept for callers that built against
// the Phase 0 stub (AGENTS.md rule: keep the surface stable).
// Phase 5's new routing logic uses native `fetch()` instead — see
// `ProxyManager.route` below.
// =============================================================

type ProxyServer = ReturnType<typeof httpProxy.createProxyServer>;

let _legacyProxy: ProxyServer | undefined;

export function getProxy(): ProxyServer {
  if (!_legacyProxy) {
    _legacyProxy = httpProxy.createProxyServer({});
  }
  return _legacyProxy;
}

// =============================================================
// mtime-cached config.yaml reader — `API_SERVER_KEY: "..."` is the
// line that lives in each tenant's config.yaml on disk. We re-read
// only when the file's mtime changes; same-second rewrites (rare)
// would keep the previous key for one extra request.
// =============================================================

type ApiKeyCache = { key: string; mtimeMs: number };
const apiKeyCache = new Map<string, ApiKeyCache>();

async function readApiServerKey(slug: string): Promise<string> {
  const filePath = path.resolve(HERMES_DATA_DIR, slug, "config.yaml");
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(filePath);
  } catch (err) {
    throw new ProxyError(
      "CONFIG_NOT_FOUND",
      `config.yaml not found for slug "${slug}" at ${filePath}`,
      err,
    );
  }
  const cached = apiKeyCache.get(slug);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return cached.key;
  }
  let yaml: string;
  try {
    yaml = await fs.readFile(filePath, "utf8");
  } catch (err) {
    throw new ProxyError(
      "CONFIG_NOT_FOUND",
      `Failed to read config.yaml at ${filePath}`,
      err,
    );
  }
  // Match `  key: "<value>"` (the line right after `api_server:` in
  // docker.ts renderConfigYaml). Anchor + m flag + capture group 1.
  const match = /^\s*key:\s*"([^"]+)"\s*$/m.exec(yaml);
  if (!match || !match[1]) {
    throw new ProxyError(
      "CONFIG_INVALID",
      `Could not parse api_server.key from ${filePath}`,
    );
  }
  apiKeyCache.set(slug, { key: match[1], mtimeMs: stat.mtimeMs });
  return match[1];
}

/**
 * Pick the upstream URL. Production ARCHITECTURE: containers run on
 * `agent-gateway-net` bridge network and the gateway hits them on
 * `internalIp:CONTAINER_API_PORT`. Single-host dev: fall back to
 * `127.0.0.1:${hostPort}` (host-side PortBindings mapping).
 */
function upstreamUrl(args: {
  internalIp: string | null;
  hostPort: number;
}): string {
  const host = args.internalIp ?? "127.0.0.1";
  const port = args.internalIp ? CONTAINER_API_PORT : args.hostPort;
  return `http://${host}:${port}${HERMES_CHAT_PATH}`;
}

// =============================================================
// ProxyManager — forwards requests from authenticated gateway
// callers to the per-client Hermes container.
//
// Stream handling decision: Next.js 15 App Router + Node 22+ native
// `fetch()` returns a Web ReadableStream on `response.body`. We pass
// that stream straight through to the returned `Response` so SSE
// (Hermes emits `text/event-stream`) and JSON both flow without
// buffering. http-proxy is retained only for the legacy stub — new
// code should use `proxyManager.route`.
// =============================================================

export class ProxyManager {
  private static passThroughHeaders(src: Headers): Headers {
    const dst = new Headers();
    for (const [k, v] of src.entries()) {
      const lower = k.toLowerCase();
      // Skip hop-by-hop + framing headers — Next.js / Node set those
      // itself based on the new Response() body. The full hop-by-hop
      // set per RFC 7230 §6.1 is covered.
      if (
        lower === "content-encoding" ||
        lower === "transfer-encoding" ||
        lower === "connection" ||
        lower === "keep-alive" ||
        lower === "te" ||
        lower === "trailer" ||
        lower === "upgrade"
      ) {
        continue;
      }
      dst.set(k, v);
    }
    return dst;
  }

  /**
   * Forward `body` to the client-resolved Hermes `/v1/chat/completions`
   * endpoint and return a Response that streams Hermes' reply back to
   * the caller. Streaming and JSON both flow through `response.body`
   * unchanged (Web ReadableStream passthrough).
   *
   * Throws ProxyError on:
   *   - no running container (CONTAINER_NOT_RUNNING)
   *   - missing / unreadable config.yaml (CONFIG_NOT_FOUND)
   *   - invalid `api_server.key` line (CONFIG_INVALID)
   *   - upstream timeout (TIMEOUT)
   *   - connection refused / DNS / TCP error (NETWORK_ERROR)
   */
  async route(args: {
    ctx: ProxyContext;
    body: unknown;
    isStream: boolean;
    requestSignal?: AbortSignal;
  }): Promise<Response> {
    // 1. Resolve the running container for this client. HermesInstance
    //    has `clientId @unique` so the lookup is direct.
    const instance = await prisma.hermesInstance.findUnique({
      where: { clientId: args.ctx.clientId },
      include: { client: { select: { slug: true } } },
    });
    if (
      !instance ||
      !instance.containerId ||
      instance.status !== "running"
    ) {
      throw new ProxyError(
        "CONTAINER_NOT_RUNNING",
        `No running container for client ${args.ctx.clientId} (status=${
          instance?.status ?? "missing"
        })`,
      );
    }

    // 2. Read the per-tenant API_SERVER_KEY from disk (cached by mtime).
    const apiKey = await readApiServerKey(args.ctx.clientSlug);

    // 3. Compose the upstream call.
    const url = upstreamUrl({
      internalIp: instance.internalIp,
      hostPort: instance.port,
    });
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      PROXY_REQUEST_TIMEOUT_MS,
    );
    // Chain the caller's AbortSignal so client disconnects also abort us.
    if (args.requestSignal) {
      if (args.requestSignal.aborted) controller.abort();
      else
        args.requestSignal.addEventListener("abort", () =>
          controller.abort(),
        );
    }

    let upstream: Response;
    try {
      upstream = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
          accept: args.isStream ? "text/event-stream" : "application/json",
          "user-agent": "agent-gateway-proxy/1.0",
        },
        body: JSON.stringify(args.body),
        signal: controller.signal,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code =
        msg.toLowerCase().includes("abort") || controller.signal.aborted
          ? "TIMEOUT"
          : "NETWORK_ERROR";
      throw new ProxyError(
        code,
        `Upstream fetch to ${url} failed: ${msg}`,
        err,
      );
    } finally {
      clearTimeout(timer);
    }

    // 4. Passthrough. For 1xx we ignore; for any other status we forward
    //    Hermes' status + headers + body. Next.js serializes the
    //    ReadableStream to the wire regardless of whether Hermes sent
    //    JSON, SSE, or chunked.
    const headers = ProxyManager.passThroughHeaders(upstream.headers);
    if (!upstream.body) {
      // Should never happen — Hermes always returns a body — but if it
      // does, return an empty response with the status code.
      return new Response(null, { status: upstream.status, headers });
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  }
}

export const proxyManager = new ProxyManager();
