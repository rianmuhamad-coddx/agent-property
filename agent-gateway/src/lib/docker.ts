import Docker, { type ContainerInspectInfo } from "dockerode";
import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Prisma, type HermesInstance } from "@prisma/client";

import { prisma } from "@/lib/db";

// =============================================================
// Environment — single source of truth for Docker-config knobs.
// Every value comes from process.env with a sensible default so the
// gateway boots in dev without explicit configuration. Override
// via .env (see .env.example).
// =============================================================

const DOCKER_SOCKET = process.env.DOCKER_SOCKET ?? "/var/run/docker.sock";
const HERMES_IMAGE =
  process.env.HERMES_IMAGE ?? "nousresearch/hermes-agent:latest";
const DOCKER_NETWORK = process.env.DOCKER_NETWORK ?? "agent-gateway-net";
const HERMES_DATA_DIR =
  process.env.HERMES_DATA_DIR ?? path.resolve(process.cwd(), "data");
const HERMES_PORT_RANGE_START = Number.parseInt(
  process.env.HERMES_PORT_RANGE_START ?? "8100",
  10,
);
const HERMES_PORT_RANGE_END = Number.parseInt(
  process.env.HERMES_PORT_RANGE_END ?? "8600",
  10,
);
const CONTAINER_API_PORT = 8642;
const HEALTH_CHECK_TIMEOUT_MS = Number.parseInt(
  process.env.HERMES_HEALTH_TIMEOUT_MS ?? "5000",
  10,
);
const PUBLIC_BASE_URL =
  process.env.PUBLIC_BASE_URL ??
  process.env.NEXTAUTH_URL ??
  "http://localhost:3000";

const MAX_ALLOCATE_RETRIES = 5;

// =============================================================
// Singleton Docker client. Sockets must NEVER be exposed over
// HTTP — see AGENTS.md rule #13. DockerManager wraps this raw
// client and provides the high-level lifecycle.
// =============================================================

const docker = new Docker({ socketPath: DOCKER_SOCKET });

/**
 * Resolve the effective image ref for the container create call.
 *   - If `HERMES_IMAGE` already includes a tag (`name:tag`), keep it
 *     regardless of the per-request `imageTag`.
 *   - If `HERMES_IMAGE` has no tag (e.g. `HERMES_IMAGE=foo`), always
 *     append `:${imageTag}` so the daemon never falls back to
 *     `:latest` silently.
 */
function resolveImageRef(imageTag: string): string {
  if (HERMES_IMAGE.includes(":")) return HERMES_IMAGE;
  const base = HERMES_IMAGE.split("/").pop() ?? HERMES_IMAGE;
  const registryPrefix = HERMES_IMAGE.slice(0, HERMES_IMAGE.length - base.length);
  return `${registryPrefix}${base}:${imageTag}`;
}

// =============================================================
// Public types
// =============================================================

export type HermesInstanceConfig = {
  clientId: string;
  modelProvider: string;
  modelName: string;
  imageTag?: string;
  metadata?: Record<string, unknown>;
};

export type HealthCheckResult = {
  healthy: boolean;
  status: "healthy" | "unhealthy" | "unreachable";
  latencyMs: number;
  error?: string;
  checkedAt: string; // ISO 8601
};

/**
 * Domain error thrown by DockerManager methods. Route handlers map
 * `code` to an HTTP status via `dockerErrorResponse` in
 * `src/lib/docker-error-response.ts`.
 */
export class DockerManagerError extends Error {
  constructor(
    public readonly code:
      | "INSTANCE_EXISTS"
      | "INSTANCE_NOT_FOUND"
      | "INSTANCE_NOT_PROVISIONED"
      | "CONTAINER_NOT_FOUND"
      | "PORT_POOL_EXHAUSTED"
      | "NETWORK_ERROR"
      | "DOCKER_UNAVAILABLE"
      | "UNKNOWN",
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "DockerManagerError";
  }
}

// =============================================================
// Lazy network bootstrap (bridge network) + data-dir prep.
// =============================================================

async function ensureNetwork(name: string): Promise<void> {
  try {
    await docker.getNetwork(name).inspect();
  } catch (err: unknown) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status !== 404) {
      throw new DockerManagerError(
        "NETWORK_ERROR",
        `Failed to inspect Docker network "${name}"`,
        err,
      );
    }
    try {
      await docker.createNetwork({
        Name: name,
        Driver: "bridge",
        Labels: { "agent-gateway.managed": "true" },
      });
    } catch (createErr: unknown) {
      const createStatus = (createErr as { statusCode?: number }).statusCode;
      // Another worker raced us and created it — treat as success.
      if (createStatus !== 409) {
        throw new DockerManagerError(
          "NETWORK_ERROR",
          `Failed to create Docker network "${name}"`,
          createErr,
        );
      }
    }
  }
}

async function ensureDataDir(rootDir: string, slug: string): Promise<string> {
  const abs = path.resolve(rootDir, slug);
  await fs.mkdir(abs, { recursive: true });
  return abs;
}

// =============================================================
// Port pool — sequential scan over the configured range,
// excluding ports attached to non-destroyed HermesInstance rows.
// `status='destroyed'` instances naturally release their port.
// =============================================================

async function findUsedPorts(): Promise<Set<number>> {
  const rows = await prisma.hermesInstance.findMany({
    where: { status: { not: "destroyed" } },
    select: { port: true },
  });
  return new Set(rows.map((r) => r.port));
}

async function allocatePort(): Promise<number> {
  if (
    !Number.isFinite(HERMES_PORT_RANGE_START) ||
    !Number.isFinite(HERMES_PORT_RANGE_END) ||
    HERMES_PORT_RANGE_START > HERMES_PORT_RANGE_END
  ) {
    throw new DockerManagerError(
      "UNKNOWN",
      `Invalid port range [${HERMES_PORT_RANGE_START}, ${HERMES_PORT_RANGE_END}]`,
    );
  }
  for (let attempt = 0; attempt < MAX_ALLOCATE_RETRIES; attempt += 1) {
    const used = await findUsedPorts();
    for (let p = HERMES_PORT_RANGE_START; p <= HERMES_PORT_RANGE_END; p += 1) {
      if (!used.has(p)) return p;
    }
  }
  throw new DockerManagerError(
    "PORT_POOL_EXHAUSTED",
    `No free port in [${HERMES_PORT_RANGE_START}, ${HERMES_PORT_RANGE_END}] after ${MAX_ALLOCATE_RETRIES} retries`,
  );
}

// =============================================================
// config.yaml renderer — plain template literal (no yaml lib).
// Hermes reads this from /opt/data/config.yaml inside the container.
// =============================================================

function renderConfigYaml(args: {
  clientId: string;
  clientSlug: string;
  modelProvider: string;
  modelName: string;
  apiServerKey: string;
  webhookUrl: string;
}): string {
  const yaml: string[] = [
    "# Auto-generated by Agent Gateway — DO NOT EDIT.",
    "client:",
    `  id: "${args.clientId}"`,
    `  slug: "${args.clientSlug}"`,
    "agent:",
    "  data_dir: /opt/data",
    "model:",
    `  provider: "${args.modelProvider}"`,
    `  name: "${args.modelName}"`,
    "  api_key_env: MODEL_API_KEY",
    "api_server:",
    "  enabled: true",
    `  port: ${CONTAINER_API_PORT}`,
    `  key: "${args.apiServerKey}"`,
    "webhook:",
    `  url: "${args.webhookUrl}"`,
    "  secret_env: WEBHOOK_SECRET",
    "logging:",
    "  level: info",
    "",
  ];
  return yaml.join("\n");
}

/**
 * Redact the API_SERVER_KEY from a YAML string before persisting to
 * the DB column. `apiServerKey` is 64 random hex chars so substring
 * matches elsewhere in the YAML are effectively impossible. The
 * full file on disk (the bind-mount target) keeps the real value;
 * the DB only stores a sanitized copy.
 */
function redactConfigYaml(yaml: string, apiServerKey: string): string {
  if (!apiServerKey) return yaml;
  return yaml.replace(apiServerKey, "<managed>");
}

// =============================================================
// HTTP health probe (Node 22+ native fetch).
// Treats 2xx as healthy; any other reachable response or transport
// error as unhealthy / unreachable. Aborts after `timeoutMs` so a
// dead container cannot block the request indefinitely.
// =============================================================

async function httpProbe(
  target: string,
  timeoutMs: number,
): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(target, {
      signal: controller.signal,
      headers: { "User-Agent": "agent-gateway-health-check/1.0" },
    });
    const latencyMs = Date.now() - start;
    const ok = res.status >= 200 && res.status < 300;
    return { ok, latencyMs, error: ok ? undefined : `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Choose what URL to probe for /health. On bridge networks the
 * gateway can reach the container via its `internalIp:CONTAINER_API_PORT`
 * directly — that's the production path per ARCHITECTURE.md §5.
 * Falls back to `127.0.0.1:${hostPort}` for single-host dev deployments
 * where the gateway runs on the same Docker host as the containers.
 */
function healthCheckTarget(args: {
  internalIp: string | null;
  hostPort: number;
}): string {
  if (args.internalIp) {
    return `http://${args.internalIp}:${CONTAINER_API_PORT}/health`;
  }
  return `http://127.0.0.1:${args.hostPort}/health`;
}

// =============================================================
// Docker log demux — when stdout/stderr are both requested without
// `follow=true` and the container's TTY is off, each frame is
// prefixed by an 8-byte header:
//   [0]      stream type (0 stdin, 1 stdout, 2 stderr)
//   [1..3]   zeros
//   [4..7]   BE uint32 size of the payload that follows
// Without demuxing, `.toString('utf8')` produces garbage before
// every line. Strip the headers inline so the dashboard log view
// is human-readable.
// =============================================================

function demuxDockerLog(buf: Buffer): string {
  const parts: string[] = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const size = buf.readUInt32BE(offset + 4);
    const start = offset + 8;
    const end = Math.min(start + size, buf.length);
    parts.push(buf.subarray(start, end).toString("utf8"));
    offset = end;
  }
  if (offset < buf.length) {
    parts.push(buf.subarray(offset).toString("utf8"));
  }
  return parts.join("");
}

// =============================================================
// Docker runtime state → Prisma InstanceStatus mapping. Centralized
// here so the mapping is defined exactly once and reused by every
// status-normalization branch below.
// =============================================================

type DockerRuntimeState = ContainerInspectInfo["State"]["Status"];

const STATUS_FROM_DOCKER: Record<DockerRuntimeState, "provisioning" | "running" | "stopped" | "error"> = {
  created: "provisioning",
  restarting: "provisioning",
  running: "running",
  paused: "stopped",
  exited: "stopped",
  dead: "error",
  removing: "error",
};

async function fetchLogs(containerId: string, tail: number): Promise<string> {
  const out = await docker.getContainer(containerId).logs({
    stdout: true,
    stderr: true,
    tail,
    follow: false,
  });
  if (Buffer.isBuffer(out)) return demuxDockerLog(out);
  return String(out);
}

async function inspectForState(
  containerId: string,
): Promise<DockerRuntimeState | null> {
  try {
    const info = await docker.getContainer(containerId).inspect();
    return info.State?.Status ?? null;
  } catch (err: unknown) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404) return null;
    throw new DockerManagerError(
      "DOCKER_UNAVAILABLE",
      `Failed to inspect container ${containerId}`,
      err,
    );
  }
}

// =============================================================
// DockerManager — high-level lifecycle for per-client Hermes
// containers. All lifecycle methods operate on `clientId` because
// `hermes_instances.client_id` is `@unique` and matches the path
// parameter used by the dashboard routes.
// =============================================================

export class DockerManager {
  /**
   * Provision a brand-new Hermes container for `clientId`.
   *
   * Race-safety:
   *   - Two simultaneous provisions for the same client → one wins, the
   *     loser catches Prisma P2002 on `client_id @unique` and is
   *     remapped to INSTANCE_EXISTS.
   *   - Two simultaneous allocatePort calls → one wins, the loser
   *     catches Prisma P2002 on `port @unique`; surfaced as
   *     PORT_POOL_EXHAUSTED so the caller can retry.
   *
   * Retry-cleanup: rows left behind by a previous failed provision
   * are visible in two states:
   *   - `status='destroyed'`  — clean teardown, no container on the daemon.
   *   - `status='error'`      — mid-flight failure, container may or may
   *     not be on the daemon (it gets cleaned in the rollback branch).
   * Both are safe to DELETE so the `client_id @unique` constraint does
   * not block the retry.
   *
   * Failure path:
   *   - Writes a `hermes_instances` row up-front so any mid-flight
   *     failure is auditable (status flipped to 'error').
   *   - Removes any partial Docker container on failure.
   *   - Optionally merges caller-supplied `metadata` into
   *     `Client.metadata` for visibility from the dashboard.
   */
  async createInstance(
    config: HermesInstanceConfig,
  ): Promise<HermesInstance> {
    // 1. Resolve canonical Client record — never trust any slug passed
    //    by the caller (rule #4).
    const client = await prisma.client.findUnique({
      where: { id: config.clientId },
      select: { id: true, slug: true, status: true, metadata: true },
    });
    if (!client) {
      throw new DockerManagerError(
        "INSTANCE_NOT_FOUND",
        `Client ${config.clientId} not found`,
      );
    }

    // 2. Pre-check for an existing non-terminal-row instance.
    //    'running' | 'provisioning' | 'stopped' all represent a live
    //    instance that the operator must stop/remove first.
    const existing = await prisma.hermesInstance.findUnique({
      where: { clientId: config.clientId },
    });
    if (
      existing &&
      existing.status !== "destroyed" &&
      existing.status !== "error"
    ) {
      throw new DockerManagerError(
        "INSTANCE_EXISTS",
        `Client ${config.clientId} already has an instance (status=${existing.status})`,
      );
    }

    // 3. Clean up terminal-stale rows so the `client_id @unique`
    //    constraint doesn't fight the next insert. Both 'destroyed'
    //    (clean teardown) and 'error' (failed mid-flight) are safe to
    //    DELETE here because the rollback branch in the catch below
    //    already removed any partial Docker container for 'error'.
    if (existing && (existing.status === "destroyed" || existing.status === "error")) {
      await prisma.hermesInstance.delete({
        where: { clientId: config.clientId },
      });
    }

    // 4. Allocate a free port before we touch Docker — DB is the source
    //    of truth so we re-check used-ports on every call (no in-memory
    //    cache to drift).
    const port = await allocatePort();
    const apiServerKey = crypto.randomBytes(32).toString("hex");
    const webhookUrl = `${PUBLIC_BASE_URL}/api/webhooks/hermes`;
    const containerName = `hermes-${client.slug}-${config.clientId.slice(0, 8)}`;
    const imageTag = config.imageTag ?? "latest";
    const imageWithTag = resolveImageRef(imageTag);

    const instance = await prisma.hermesInstance.create({
      data: {
        clientId: config.clientId,
        containerName,
        port,
        imageTag,
        status: "provisioning",
        modelProvider: config.modelProvider,
        modelName: config.modelName,
        configYaml: "", // populated below once the file is on disk
      },
    });

    try {
      // 5. Network + data dir + config.yaml on disk so the bind mount
      //    points at a real file. Hermes reads /opt/data/config.yaml on
      //    startup.
      await ensureNetwork(DOCKER_NETWORK);
      const dataDir = await ensureDataDir(HERMES_DATA_DIR, client.slug);
      const yaml = renderConfigYaml({
        clientId: client.id,
        clientSlug: client.slug,
        modelProvider: config.modelProvider,
        modelName: config.modelName,
        apiServerKey,
        webhookUrl,
      });
      await fs.writeFile(path.join(dataDir, "config.yaml"), yaml, "utf8");

      // 6. Create + start.
      const opts: Docker.ContainerCreateOptions = {
        name: containerName,
        Image: imageWithTag,
        Env: [
          "API_SERVER_ENABLED=true",
          `API_SERVER_KEY=${apiServerKey}`,
          `MODEL_PROVIDER=${config.modelProvider}`,
          `MODEL_NAME=${config.modelName}`,
          `WEBHOOK_URL=${webhookUrl}`,
          // WEBHOOK_SECRET is the shared HMAC secret Hermes uses to
          // sign outbound webhook bodies to /api/webhooks/hermes (Phase
          // 6). Without env injection here, Hermes cannot sign —
          // gateway verification fails closed. Empty string is the
          // fail-closed default; operators MUST set the env var in
          // .env (see .env.example, T0.6).
          `WEBHOOK_SECRET=${process.env.WEBHOOK_SECRET ?? ""}`,
          `CONTAINER_CLIENT_ID=${client.id}`,
          `CONTAINER_CLIENT_SLUG=${client.slug}`,
        ],
        ExposedPorts: { [`${CONTAINER_API_PORT}/tcp`]: {} },
        HostConfig: {
          PortBindings: {
            [`${CONTAINER_API_PORT}/tcp`]: [{ HostPort: String(port) }],
          },
          Mounts: [
            {
              Type: "bind",
              Source: dataDir,
              Target: "/opt/data",
              ReadOnly: false,
            },
          ],
          NetworkMode: DOCKER_NETWORK,
          RestartPolicy: { Name: "unless-stopped" },
        },
        NetworkingConfig: {
          EndpointsConfig: { [DOCKER_NETWORK]: {} },
        },
        Labels: {
          "agent-gateway.managed": "true",
          "agent-gateway.clientId": config.clientId,
          "agent-gateway.clientSlug": client.slug,
        },
      };

      const container = await docker.createContainer(opts);
      await container.start();
      const inspect: ContainerInspectInfo = await container.inspect();

      const internalIp =
        inspect.NetworkSettings?.Networks?.[DOCKER_NETWORK]?.IPAddress ?? null;

      // 7. Persist final state. The DB-stored YAML has the key
      //    redacted so the column isn't a credential leak; the bind
      //    mount on disk still has the real value.
      const dbYaml = redactConfigYaml(yaml, apiServerKey);
      return await prisma.hermesInstance.update({
        where: { id: instance.id },
        data: {
          containerId: inspect.Id,
          internalIp,
          status: "running",
          configYaml: dbYaml,
          lastHealthCheck: new Date(),
        },
      });
    } catch (err) {
      // Rollback: flip DB row to 'error' so the dashboard surfaces it,
      // and try to clean up any partial Docker container.
      await prisma.hermesInstance
        .update({
          where: { id: instance.id },
          data: { status: "error", containerId: null, internalIp: null },
        })
        .catch(() => {
          /* best effort */
        });
      try {
        const c = docker.getContainer(containerName);
        await c.inspect();
        await c.remove({ force: true });
      } catch {
        /* container may not exist; nothing to clean up */
      }
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const target = (err.meta?.target as string[] | undefined)?.join(",");
        if (target?.includes("port")) {
          throw new DockerManagerError(
            "PORT_POOL_EXHAUSTED",
            `Port ${port} raced; another allocator won. Retry.`,
            err,
          );
        }
        if (target?.includes("client_id")) {
          throw new DockerManagerError(
            "INSTANCE_EXISTS",
            `Client ${config.clientId} raced; another provision won.`,
            err,
          );
        }
      }
      throw err instanceof DockerManagerError
        ? err
        : new DockerManagerError("UNKNOWN", (err as Error).message, err);
    } finally {
      // 8. Optional metadata merge — operator-supplied metadata flows
      //    into Client.metadata so the dashboard can surface it (Phase
      //    8 will formalize this for skill assignments).
      if (config.metadata && Object.keys(config.metadata).length > 0) {
        const merged = {
          ...((client.metadata as Record<string, unknown> | null) ?? {}),
          ...config.metadata,
          lastProvisionedAt: new Date().toISOString(),
        };
        await prisma.client
          .update({
            where: { id: client.id },
            data: { metadata: merged as Prisma.InputJsonValue },
          })
          .catch((mergeErr) => {
            // Don't fail the provision if metadata merge fails — the
            // container is already created and the merge is a side-effect.
            console.error("client metadata merge after provision failed", mergeErr);
          });
      }
    }
  }

  /** Start the container backing `clientId`. Idempotent. */
  async startInstance(clientId: string): Promise<HermesInstance> {
    const instance = await prisma.hermesInstance.findUnique({
      where: { clientId },
    });
    if (!instance) {
      throw new DockerManagerError(
        "INSTANCE_NOT_FOUND",
        `No instance for client ${clientId}`,
      );
    }
    if (!instance.containerId) {
      throw new DockerManagerError(
        "INSTANCE_NOT_PROVISIONED",
        `Client ${clientId} instance is not yet provisioned (containerId is null)`,
      );
    }
    const state = await inspectForState(instance.containerId);
    if (state && state !== "running") {
      await docker.getContainer(instance.containerId).start();
    }
    return prisma.hermesInstance.update({
      where: { id: instance.id },
      data: { status: "running", lastHealthCheck: new Date() },
    });
  }

  /** Stop the container backing `clientId`. Idempotent. */
  async stopInstance(clientId: string): Promise<HermesInstance> {
    const instance = await prisma.hermesInstance.findUnique({
      where: { clientId },
    });
    if (!instance) {
      throw new DockerManagerError(
        "INSTANCE_NOT_FOUND",
        `No instance for client ${clientId}`,
      );
    }
    if (!instance.containerId) {
      // Nothing to stop; just normalize the DB row.
      return prisma.hermesInstance.update({
        where: { id: instance.id },
        data: { status: "stopped" },
      });
    }
    try {
      await docker.getContainer(instance.containerId).stop({ t: 10 });
    } catch (err: unknown) {
      const status = (err as { statusCode?: number }).statusCode;
      // 304 = already stopped, 404 = already gone — both are fine.
      if (status !== 304 && status !== 404) {
        await prisma.hermesInstance.update({
          where: { id: instance.id },
          data: { status: "error" },
        });
        throw new DockerManagerError(
          "DOCKER_UNAVAILABLE",
          `Failed to stop container ${instance.containerId}`,
          err,
        );
      }
    }
    return prisma.hermesInstance.update({
      where: { id: instance.id },
      data: { status: "stopped" },
    });
  }

  /** Restart the container backing `clientId` (Docker `restart`). */
  async restartInstance(clientId: string): Promise<HermesInstance> {
    const instance = await prisma.hermesInstance.findUnique({
      where: { clientId },
    });
    if (!instance) {
      throw new DockerManagerError(
        "INSTANCE_NOT_FOUND",
        `No instance for client ${clientId}`,
      );
    }
    if (!instance.containerId) {
      throw new DockerManagerError(
        "INSTANCE_NOT_PROVISIONED",
        `Client ${clientId} instance is not yet provisioned`,
      );
    }
    await docker.getContainer(instance.containerId).restart({ t: 10 });
    return prisma.hermesInstance.update({
      where: { id: instance.id },
      data: { status: "running", lastHealthCheck: new Date() },
    });
  }

  /**
   * Destroy the container backing `clientId`. Idempotent. On success
   * the HermesInstance row stays with status='destroyed' for audit /
   * port bookkeeping; `containerId` is nulled so re-provision is
   * allowed.
   */
  async removeInstance(clientId: string): Promise<HermesInstance> {
    const instance = await prisma.hermesInstance.findUnique({
      where: { clientId },
    });
    if (!instance) {
      throw new DockerManagerError(
        "INSTANCE_NOT_FOUND",
        `No instance for client ${clientId}`,
      );
    }
    if (instance.containerId) {
      try {
        await docker
          .getContainer(instance.containerId)
          .remove({ force: true });
      } catch (err: unknown) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status !== 404 && status !== 409) {
          await prisma.hermesInstance.update({
            where: { id: instance.id },
            data: { status: "error" },
          });
          throw new DockerManagerError(
            "DOCKER_UNAVAILABLE",
            `Failed to remove container ${instance.containerId}`,
            err,
          );
        }
      }
    }
    return prisma.hermesInstance.update({
      where: { id: instance.id },
      data: {
        status: "destroyed",
        containerId: null,
        internalIp: null,
      },
    });
  }

  /**
   * Tail the container's stdout/stderr logs (demuxed). Returns "" if
   * the container is gone or not yet provisioned.
   */
  async getInstanceLogs(
    clientId: string,
    tail: number = 100,
  ): Promise<string> {
    const instance = await prisma.hermesInstance.findUnique({
      where: { clientId },
    });
    if (!instance) {
      throw new DockerManagerError(
        "INSTANCE_NOT_FOUND",
        `No instance for client ${clientId}`,
      );
    }
    if (!instance.containerId) return "";
    try {
      return await fetchLogs(
        instance.containerId,
        Math.max(1, Math.min(tail, 1000)),
      );
    } catch (err: unknown) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404) return "";
      throw err instanceof DockerManagerError
        ? err
        : new DockerManagerError(
            "DOCKER_UNAVAILABLE",
            `Failed to fetch logs for ${instance.containerId}`,
            err,
          );
    }
  }

  /**
   * Probe the Hermes API. Two steps:
   *   1. `inspect` to see if the daemon thinks the container is running.
   *   2. HTTP GET /health, preferring `internalIp:CONTAINER_API_PORT`
   *      (production on the bridge network) and falling back to
   *      `127.0.0.1:${port}` (single-host dev).
   * Updates `lastHealthCheck` on success; flips status to `stopped` or
   * `error` on failure.
   */
  async healthCheck(
    clientId: string,
  ): Promise<{ instance: HermesInstance; health: HealthCheckResult }> {
    const instance = await prisma.hermesInstance.findUnique({
      where: { clientId },
    });
    if (!instance) {
      throw new DockerManagerError(
        "INSTANCE_NOT_FOUND",
        `No instance for client ${clientId}`,
      );
    }
    if (!instance.containerId) {
      return {
        instance,
        health: {
          healthy: false,
          status: "unreachable",
          latencyMs: 0,
          error: "Instance is not yet provisioned (containerId is null)",
          checkedAt: new Date().toISOString(),
        },
      };
    }

    const state = await inspectForState(instance.containerId);
    if (!state || state !== "running") {
      const health: HealthCheckResult = {
        healthy: false,
        status: "unreachable",
        latencyMs: 0,
        error: state
          ? `Container state is "${state}", not "running"`
          : "Container no longer exists on the daemon",
        checkedAt: new Date().toISOString(),
      };
      const updated = await prisma.hermesInstance.update({
        where: { id: instance.id },
        data: {
          status: STATUS_FROM_DOCKER[state ?? "dead"] ?? "error",
          lastHealthCheck: new Date(),
        },
      });
      return { instance: updated, health };
    }

    const target = healthCheckTarget({
      internalIp: instance.internalIp,
      hostPort: instance.port,
    });
    const probe = await httpProbe(target, HEALTH_CHECK_TIMEOUT_MS);
    const health: HealthCheckResult = {
      healthy: probe.ok,
      status: probe.ok ? "healthy" : "unhealthy",
      latencyMs: probe.latencyMs,
      error: probe.error,
      checkedAt: new Date().toISOString(),
    };
    const updated = await prisma.hermesInstance.update({
      where: { id: instance.id },
      data: {
        lastHealthCheck: new Date(),
        status: probe.ok ? "running" : "error",
      },
    });
    return { instance: updated, health };
  }

  /**
   * List HermesInstance records (DB-side view). `filter.status='all'`
   * returns every row including destroyed; otherwise narrows by the
   * enum value.
   */
  async listContainers(
    filter?: {
      clientId?: string;
      status?:
        | "all"
        | "running"
        | "stopped"
        | "provisioning"
        | "error"
        | "destroyed";
    },
  ): Promise<HermesInstance[]> {
    return prisma.hermesInstance.findMany({
      where: {
        ...(filter?.clientId ? { clientId: filter.clientId } : {}),
        ...(filter?.status && filter.status !== "all"
          ? { status: filter.status }
          : {}),
      },
      orderBy: { createdAt: "asc" },
    });
  }
}

// =============================================================
// Singleton export — every caller resolves to the same manager so
// Docker's connection pool / socket state is reused.
// =============================================================

export const dockerManager = new DockerManager();
export { docker };
export { STATUS_FROM_DOCKER };
