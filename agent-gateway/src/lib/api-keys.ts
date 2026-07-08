import { createHash, randomBytes } from "node:crypto";

// =============================================================
// Phase 12 T12.5 — API key generation, hashing, and prefix helpers.
//
// Format: `agw_` + 32 lowercase hex chars (16 random bytes from
// `crypto.randomBytes(16)`). Total 36 chars.
//
// Hash storage: `api_keys.key_hash` (VarChar(64)) holds the SHA-256
// hex of the plaintext. SHA-256 is the right choice for high-entropy
// API keys because:
//   - 16 random bytes = 128 bits of entropy → rainbow tables are
//     infeasible even for a stolen hash DB.
//   - Hot-path lookup (every gateway request) needs to be
//     sub-millisecond; bcrypt's intentional CPU cost (~100ms) would
//     10× every chat-completion latency for marginal benefit on
//     high-entropy keys.
//   - Industry standard (GitHub, Stripe, OpenAI) — operators
//     recognize the format and the verification model.
//
// Plaintext lifecycle:
//   - Generated server-side, returned to the operator ONCE in the
//     POST /api/clients/[id]/keys response body.
//   - Never persisted: `api_keys` has no `plaintext` column.
//   - Never logged: `console.*` only sees `keyPrefix` (first 12
//     chars), never the full key or hash.
//   - Never returned in GET responses: the list endpoint projects
//     `keyPrefix` + metadata only.
//
// Prefix (`api_keys.key_prefix`, VarChar(12)) is the first 12 chars
// of the plaintext — `agw_` + 8 hex chars. The dashboard uses it as
// the "human handle" for the key without revealing the secret tail.
// =============================================================

export const API_KEY_PREFIX = "agw_";
export const API_KEY_HEX_LENGTH = 32; // 16 random bytes → 32 hex chars
export const API_KEY_TOTAL_LENGTH = API_KEY_PREFIX.length + API_KEY_HEX_LENGTH; // 36
export const API_KEY_HASH_ALGO = "sha256";
export const API_KEY_HASH_LENGTH = 64; // hex

export type GeneratedApiKey = {
  /** Full plaintext — return to operator ONCE then discard. */
  plaintext: string;
  /** First 12 chars (`agw_` + 8 hex). Persist as `key_prefix`. */
  prefix: string;
  /** 64-char hex SHA-256. Persist as `key_hash`. */
  hash: string;
};

/**
 * Generate a new API key. Returns the plaintext + the precomputed
 * `prefix` (for the dashboard display) + the `hash` (for the DB).
 *
 * Uses `crypto.randomBytes(16)` for 128 bits of entropy. Hex-encodes
 * to 32 lowercase chars and prepends `agw_` for the plaintext form.
 * The hash is computed via `createHash("sha256").update(plaintext)`
 * matching the read path in `src/lib/api-key-auth.ts`.
 *
 * Caller MUST:
 *   - Return the `plaintext` exactly once in the POST response.
 *   - Persist `prefix` + `hash` on the new `api_keys` row.
 *   - Never log the plaintext or hash (log the `prefix` only).
 */
export function generateApiKey(): GeneratedApiKey {
  const randomPart = randomBytes(16).toString("hex"); // 32 hex chars
  const plaintext = `${API_KEY_PREFIX}${randomPart}`;
  if (plaintext.length !== API_KEY_TOTAL_LENGTH) {
    // Defense-in-depth: randomBytes(16).toString("hex") is deterministic
    // length 32; if a future Node.js release breaks that contract, we
    // want to know before leaking an under-length key into the DB.
    throw new Error(
      `api-key plaintext length drift: expected ${API_KEY_TOTAL_LENGTH}, got ${plaintext.length}`,
    );
  }
  const prefix = plaintext.slice(0, 12);
  if (prefix.length !== 12) {
    throw new Error(`api-key prefix length drift: expected 12, got ${prefix.length}`);
  }
  const hash = createHash(API_KEY_HASH_ALGO).update(plaintext).digest("hex");
  if (hash.length !== API_KEY_HASH_LENGTH) {
    throw new Error(`api-key hash length drift: expected ${API_KEY_HASH_LENGTH}, got ${hash.length}`);
  }
  return { plaintext, prefix, hash };
}

/**
 * Hash an existing plaintext key for lookup or verification. Mirrors
 * `api-key-auth.ts`'s read path so a `findUnique({ where: { keyHash } })`
 * using the result of this function will always find the row.
 */
export function hashApiKey(plaintext: string): string {
  if (!plaintext.startsWith(API_KEY_PREFIX)) {
    throw new Error(
      `api-key plaintext must start with ${API_KEY_PREFIX} (got prefix ${plaintext.slice(0, 4)})`,
    );
  }
  return createHash(API_KEY_HASH_ALGO).update(plaintext).digest("hex");
}

/**
 * Derive the 12-char prefix from a plaintext. Used by tests + the
 * UI to display the same `keyPrefix` value that ends up in the DB.
 */
export function deriveKeyPrefix(plaintext: string): string {
  if (plaintext.length < 12) {
    throw new Error("api-key plaintext too short to derive prefix");
  }
  return plaintext.slice(0, 12);
}

/**
 * Validate the format of a plaintext key (for input hardening — the
 * real source of truth is the SHA-256 hash lookup). Cheap regex check
 * rejects obvious mistakes before we hit the DB.
 */
export function isWellFormedApiKey(plaintext: string): boolean {
  return new RegExp(`^${API_KEY_PREFIX}[a-f0-9]{${API_KEY_HEX_LENGTH}}$`).test(plaintext);
}
