/**
 * Shared types used across phases. Keep this file framework-agnostic —
 * do not import Next.js, Prisma, or any infra-bound types here.
 */

/**
 * Discriminated-union return type. Forces callers to handle the `error`
 * branch explicitly and keeps `throw` for truly exceptional cases only.
 *
 * @example
 *   const r = await someOp();
 *   if (!r.ok) return NextResponse.json({ error: r.error.message }, { status: 500 });
 *   return NextResponse.json(r.value);
 */
export type Result<T, E = Error> = { ok: true; value: T } | { ok: false; error: E };

// Phase ≥ 4 will add:
//   export type ClientTier = 'basic' | 'pro' | 'enterprise';
//   export type InstanceStatus = 'provisioning' | 'running' | 'stopped' | 'error';
