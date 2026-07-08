import { createHash } from "node:crypto";
import type { Tier } from "@prisma/client";

import { prisma } from "@/lib/db";

/**
 * Authenticated client context attached to a verified gateway request.
 * NEVER hardcode `client_id` downstream — always resolve from this
 * shape (AGENTS.md rule #4).
 */
export type AuthedClient = {
  id: string;
  slug: string;
  name: string;
  tier: Tier;
  apiKeyId: string;
  scopes: string[];
  rateLimitRpm: number;
};

export type ApiKeyAuthError =
  | "missing"
  | "malformed"
  | "unknown"
  | "inactive"
  | "expired"
  | "scope-missing";

export type ApiKeyAuthResult =
  | { ok: true; client: AuthedClient }
  | { ok: false; error: ApiKeyAuthError; detail?: string };

/**
 * Validate `Authorization: Bearer <key>` and return the associated client.
 *
 * Convention enforced here:
 *   - The plaintext key is prefixed `agw_` so we never accidentally
 *     hash a non-key token (e.g. an OAuth Bearer accidentally forwarded).
 *   - The DB stores the SHA-256 hex of the plaintext (api_keys.key_hash).
 *     Phase 12 (T12.5) generates keys in this format and hashes before
 *     storing — we never persist the plaintext server-side.
 *   - We resolve `client_id` dynamically from the validated key. Callers
 *     MUST consume the returned `client.id`, never invent one.
 *
 * Returns a discriminated Result so route handlers can branch without
 * exceptions and surface structured error codes (AGENTS.md error-handling
 * standard).
 */
export async function authenticateBearer(
  authorizationHeader: string | null,
  requiredScope = "chat",
): Promise<ApiKeyAuthResult> {
  if (!authorizationHeader) {
    return { ok: false, error: "missing" };
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader);
  if (!match) {
    return { ok: false, error: "malformed" };
  }

  const plaintext = match[1];
  if (!plaintext.startsWith("agw_")) {
    return { ok: false, error: "malformed", detail: "Key prefix" };
  }

  const keyHash = createHash("sha256").update(plaintext).digest("hex");

  const apiKey = await prisma.apiKey.findUnique({
    where: { keyHash },
    include: { client: true },
  });

  if (!apiKey) return { ok: false, error: "unknown" };
  if (!apiKey.isActive) return { ok: false, error: "inactive" };
  if (apiKey.expiresAt && apiKey.expiresAt < new Date()) {
    return { ok: false, error: "expired" };
  }

  const scopes = (apiKey.scopes as string[]) ?? [];
  if (!scopes.includes(requiredScope)) {
    return { ok: false, error: "scope-missing", detail: requiredScope };
  }

  // Fire-and-forget: don't block the request on bookkeeping write.
  prisma.apiKey
    .update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date() },
    })
    .catch((err) => {
      console.error("api-key-auth: last_used_at update failed", err);
    });

  return {
    ok: true,
    client: {
      id: apiKey.client.id,
      slug: apiKey.client.slug,
      name: apiKey.client.name,
      tier: apiKey.client.tier,
      apiKeyId: apiKey.id,
      scopes,
      rateLimitRpm: apiKey.rateLimitRpm,
    },
  };
}
