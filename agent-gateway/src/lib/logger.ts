import { getRequestContext } from "@/lib/request-context";

// =============================================================
// Phase 13 — minimal JSON logger.
//
// Emits ONE JSON object per line to stdout (info/debug) or stderr
// (warn/error). No external dependency (pino is overkill for ~25
// call sites; a 30-line AsyncLocalStorage-aware logger covers the
// project surface).
//
// Request context: `logger.info(msg, meta)` automatically stamps
// `requestId`, `method`, `path` from the AsyncLocalStorage frame
// initialized in the route handler via `withRequestContext` (see
// `request-context.ts`). Outside a request frame (cron, startup,
// background jobs) the requestId is omitted — the log line is
// still valid JSON.
//
// Output shape:
//   { "timestamp": "2026-07-08T12:34:56.789Z",
//     "level": "info",
//     "message": "...",
//     "requestId": "uuid-...",    // when in a request frame
//     "method": "POST",            // optional
//     "path": "/api/...",          // optional
//     ...meta                      // caller-supplied
//   }
//
// Dev ergonomics: when `NODE_ENV !== "production"`, the `debug`
// level is included. In production, `debug` is suppressed. This
// avoids paying a serialization cost for hot-path chatter without
// dropping the call sites.
// =============================================================

export type LogLevel = "debug" | "info" | "warn" | "error";

const DEV_LEVELS: ReadonlySet<LogLevel> = new Set([
  "debug",
  "info",
  "warn",
  "error",
]);

const PROD_LEVELS: ReadonlySet<LogLevel> = new Set(["info", "warn", "error"]);

function activeLevels(): ReadonlySet<LogLevel> {
  return process.env.NODE_ENV === "production" ? PROD_LEVELS : DEV_LEVELS;
}

function emit(level: LogLevel, message: string, meta?: Record<string, unknown>) {
  if (!activeLevels().has(level)) return;
  const ctx = getRequestContext();
  const line: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    message,
  };
  if (ctx?.requestId) line.requestId = ctx.requestId;
  if (ctx?.method) line.method = ctx.method;
  if (ctx?.path) line.path = ctx.path;
  if (ctx?.meta) {
    for (const [k, v] of Object.entries(ctx.meta)) {
      if (line[k] === undefined) line[k] = v;
    }
  }
  if (meta) {
    for (const [k, v] of Object.entries(meta)) {
      if (line[k] === undefined) line[k] = v;
    }
  }
  // Use the right stream: warn/error → stderr; info/debug → stdout.
  // Keeps the format predictable for log shippers (Datadog, Loki).
  const text = JSON.stringify(line);
  if (level === "warn" || level === "error") {
    console.error(text);
  } else {
    console.log(text);
  }
}

export const logger = {
  debug(message: string, meta?: Record<string, unknown>): void {
    emit("debug", message, meta);
  },
  info(message: string, meta?: Record<string, unknown>): void {
    emit("info", message, meta);
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    emit("warn", message, meta);
  },
  error(message: string, meta?: Record<string, unknown>): void {
    emit("error", message, meta);
  },
  /**
   * Build a child logger that prefixes every call with `meta`.
   * Useful for grouping context like `{ clientId, requestId }` so
   * downstream call sites don't have to repeat the keys.
   */
  child(extra: Record<string, unknown>): {
    debug: (m: string, meta?: Record<string, unknown>) => void;
    info: (m: string, meta?: Record<string, unknown>) => void;
    warn: (m: string, meta?: Record<string, unknown>) => void;
    error: (m: string, meta?: Record<string, unknown>) => void;
  } {
    return {
      debug: (m, meta) => emit("debug", m, { ...extra, ...meta }),
      info: (m, meta) => emit("info", m, { ...extra, ...meta }),
      warn: (m, meta) => emit("warn", m, { ...extra, ...meta }),
      error: (m, meta) => emit("error", m, { ...extra, ...meta }),
    };
  },
};
