"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { signIn, signOut } from "@/lib/auth";
import type { ApiKeyCreateResponse } from "@/lib/validation/api-keys";

// =============================================================
// Dashboard server actions (Phase 9).
//
// Each action is a thin wrapper over the existing `/api/*` route
// via an in-process fetch. Reusing the API layer keeps a single
// source of truth for:
//   - Zod validation (already on every mutating route)
//   - Auth (`requireSession()` per Phase 8 rules)
//   - Error mapping (P2002 → 409, P2025 → 404, etc.)
//
// Errors are unwrapped into typed Error subclasses so client
// components can show a structured Sonner toast:
//   {UnauthenticatedError, ValidationError, ConflictError,
//    NotFoundError, ServerError}
// =============================================================

class DashboardActionError extends Error {
  constructor(
    public readonly code:
      | "UNAUTHENTICATED"
      | "VALIDATION"
      | "CONFLICT"
      | "NOT_FOUND"
      | "DUPLICATE"
      | "ALREADY_ASSIGNED"
      | "ALREADY_ARCHIVED"
      | "INSTANCE_EXISTS"
      | "SERVER",
    message: string,
  ) {
    super(message);
    this.name = "DashboardActionError";
  }
}

async function internalFetch(path: string, init: RequestInit = {}) {
  const origin =
    process.env.PUBLIC_BASE_URL ??
    process.env.NEXTAUTH_URL ??
    "http://localhost:3000";
  const cookieJar = await cookies();
  const cookieHeader = cookieJar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const forwardedHeaders = new Headers(init.headers);
  if (cookieHeader) forwardedHeaders.set("cookie", cookieHeader);
  const res = await fetch(`${origin}${path}`, {
    ...init,
    headers: forwardedHeaders,
    cache: "no-store",
  });
  if (!res.ok) {
    let body: { error?: string; code?: string } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      // non-JSON error body — fall through with status-only mapping
    }
    const error = body.error ?? `Request failed (${res.status})`;
    const code = mapStatusToCode(res.status, body.code);
    throw new DashboardActionError(code, error);
  }
  if (res.status === 204) return undefined;
  return res.json();
}

function mapStatusToCode(
  status: number,
  bodyCode: string | undefined,
): DashboardActionError["code"] {
  if (status === 401 || status === 403) return "UNAUTHENTICATED";
  if (status === 404) return "NOT_FOUND";
  if (status === 409) {
    if (bodyCode === "DUPLICATE_SKILL") return "DUPLICATE";
    if (bodyCode === "ALREADY_ASSIGNED") return "ALREADY_ASSIGNED";
    if (bodyCode === "INSTANCE_EXISTS") return "INSTANCE_EXISTS";
    return "CONFLICT";
  }
  if (status === 400) return "VALIDATION";
  return "SERVER";
}

// --- Auth -----------------------------------------------------------

export async function signOutAction() {
  await signOut({ redirectTo: "/login" });
}

export async function signInWithCredentials(formData: FormData) {
  const email = formData.get("email");
  const password = formData.get("password");
  if (typeof email !== "string" || typeof password !== "string") {
    throw new DashboardActionError(
      "VALIDATION",
      "Email and password are required",
    );
  }
  try {
    await signIn("credentials", {
      email,
      password,
      redirectTo: "/dashboard",
    });
  } catch (err) {
    // NextAuth throws a special `NEXT_REDIRECT` error after a successful
    // redirect — re-throw it so the server-action runtime can complete
    // the navigation.
    if (err instanceof Error && err.message === "NEXT_REDIRECT") throw err;
    throw new DashboardActionError(
      "UNAUTHENTICATED",
      "Invalid email or password",
    );
  }
}

// --- Client CRUD ---------------------------------------------------

export async function createClientAction(input: unknown) {
  const result = await internalFetch("/api/clients", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  revalidatePath("/dashboard/clients");
  revalidatePath("/dashboard");
  return result;
}

export async function updateClientAction(clientId: string, input: unknown) {
  const result = await internalFetch(`/api/clients/${clientId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  revalidatePath("/dashboard/clients");
  revalidatePath(`/dashboard/clients/${clientId}`);
  return result;
}

export async function archiveClientAction(clientId: string) {
  const result = await internalFetch(`/api/clients/${clientId}`, {
    method: "DELETE",
  });
  revalidatePath("/dashboard/clients");
  revalidatePath(`/dashboard/clients/${clientId}`);
  // /dashboard's `overviewStats.clientCount` excludes archived clients,
  // so we must also invalidate the Overview or that stat reads stale.
  revalidatePath("/dashboard");
  return result;
}

// --- Instance lifecycle --------------------------------------------

export async function provisionInstanceAction(clientId: string) {
  const result = await internalFetch(
    `/api/clients/${clientId}/instance/provision`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    },
  );
  revalidatePath(`/dashboard/clients/${clientId}`);
  return result;
}

export async function startInstanceAction(clientId: string) {
  await internalFetch(`/api/clients/${clientId}/instance/start`, {
    method: "POST",
  });
  // `revalidatePath(...)` is sufficient — the client detail page reads
  // through the same loader function and will get fresh data on the
  // next render. We do NOT call `redirect()` from a server action
  // invoked via RPC from a client component's `onClick` (the redirect
  // signal is unreliable in that flow; use revalidation alone).
  revalidatePath(`/dashboard/clients/${clientId}`);
}

export async function stopInstanceAction(clientId: string) {
  await internalFetch(`/api/clients/${clientId}/instance/stop`, {
    method: "POST",
  });
  revalidatePath(`/dashboard/clients/${clientId}`);
}

export async function restartInstanceAction(clientId: string) {
  await internalFetch(`/api/clients/${clientId}/instance/restart`, {
    method: "POST",
  });
  revalidatePath(`/dashboard/clients/${clientId}`);
}

// --- Skill CRUD ----------------------------------------------------

export async function createSkillAction(input: unknown) {
  const result = await internalFetch("/api/skills", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  revalidatePath("/dashboard/skills");
  return result;
}

export async function updateSkillAction(skillId: string, input: unknown) {
  const result = await internalFetch(`/api/skills/${skillId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  revalidatePath("/dashboard/skills");
  revalidatePath(`/dashboard/skills/${skillId}`);
  return result;
}

export async function archiveSkillAction(skillId: string) {
  await internalFetch(`/api/skills/${skillId}`, { method: "DELETE" });
  revalidatePath("/dashboard/skills");
  revalidatePath(`/dashboard/skills/${skillId}`);
}

// --- Skill assignment to clients ----------------------------------

export async function assignSkillAction(
  clientId: string,
  input: { skillId: string; config?: Record<string, unknown> },
) {
  const result = await internalFetch(`/api/clients/${clientId}/skills`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  revalidatePath(`/dashboard/clients/${clientId}`);
  return result;
}

export async function unassignSkillAction(clientId: string, skillId: string) {
  await internalFetch(`/api/clients/${clientId}/skills/${skillId}`, {
    method: "DELETE",
  });
  revalidatePath(`/dashboard/clients/${clientId}`);
}

// --- API key management (Phase 12 T12.1–T12.4) ------------------
//
// Server actions over the `/api/clients/[id]/keys*` route surface.
// The `createApiKeyAction` returns the response body, which includes
// the plaintext ONCE — callers MUST surface the plaintext to the
// operator immediately (e.g. inside a one-time reveal card) and
// must never log it. The `revokeApiKeyAction` and `deleteApiKeyAction`
// paths are intentionally separated: revoke is the soft-delete
// (preserves the audit row + lastUsedAt), delete is the hard path.

export type CreateApiKeyInput = {
  name: string;
  scopes?: string[];
  rateLimitRpm?: number;
  expiresAt?: string;
};

export async function createApiKeyAction(
  clientId: string,
  input: CreateApiKeyInput,
): Promise<ApiKeyCreateResponse> {
  // The route returns the POST response body verbatim. We narrow
  // the `unknown` from `internalFetch` to the validated response
  // shape so the dashboard gets a typed contract — defensive
  // against future route-shape changes.
  const result = (await internalFetch(`/api/clients/${clientId}/keys`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  })) as ApiKeyCreateResponse;
  revalidatePath(`/dashboard/clients/${clientId}`);
  return result;
}

export type UpdateApiKeyInput = {
  name?: string;
  scopes?: string[];
  rateLimitRpm?: number;
  isActive?: boolean;
  expiresAt?: string | null;
};

export async function updateApiKeyAction(
  clientId: string,
  keyId: string,
  input: UpdateApiKeyInput,
) {
  const result = await internalFetch(
    `/api/clients/${clientId}/keys/${keyId}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  revalidatePath(`/dashboard/clients/${clientId}`);
  return result;
}

export async function revokeApiKeyAction(clientId: string, keyId: string) {
  // Soft revoke: PATCH isActive=false. Preserves the row + lastUsedAt
  // for support diagnostics. The `internalFetch` returns the
  // updated projection so the dashboard can confirm the flip.
  const result = await internalFetch(
    `/api/clients/${clientId}/keys/${keyId}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    },
  );
  revalidatePath(`/dashboard/clients/${clientId}`);
  return result;
}

export async function deleteApiKeyAction(clientId: string, keyId: string) {
  // Hard delete: removes the api_keys row entirely. The route
  // returns 204 (no body); the `internalFetch` returns undefined for
  // 204 and we mirror that here.
  await internalFetch(`/api/clients/${clientId}/keys/${keyId}`, {
    method: "DELETE",
  });
  revalidatePath(`/dashboard/clients/${clientId}`);
}

export { DashboardActionError };
