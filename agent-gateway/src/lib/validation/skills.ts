import { z } from "zod";

// =============================================================
// Zod schemas for /api/skills and /api/clients/[id]/skills (Phase 8).
//
// SKILLS_SPEC.md defines a Skill as a YAML-frontmatter Markdown
// document. We don't parse the frontmatter server-side — the
// dashboard renders it; the gateway stores the raw text in
// `skills.skill_md`.
// =============================================================

/**
 * Reference files manifest entry. Mirrors `references/*` described
 * in SKILLS_SPEC.md. Stored in `skills.reference_files` as JSONB.
 */
const referenceFileSchema = z.object({
  name: z.string().trim().min(1).max(255),
  description: z.string().max(500).optional(),
  path: z.string().trim().min(1).max(500),
});

/**
 * Script files manifest entry. Stored in `skills.script_files` as
 * JSONB. Same shape as reference files for schema simplicity.
 */
const scriptFileSchema = z.object({
  name: z.string().trim().min(1).max(255),
  description: z.string().max(500).optional(),
  path: z.string().trim().min(1).max(500),
});

// Loose semver regex — accepts `1.0.0`, `1.0.0-rc.1`, `1.0.0+build.5`.
const semverRegex = /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.\-]+)?$/;

// Kebab-case name regex — names are URIs / skill identifiers.
const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Shared URL-toggle schema. Accepts only the explicit "true"/"false"
 * string tokens (URL params are always strings). `z.coerce.boolean()`
 * would be unsafe because `Boolean("false") === true` — any non-empty
 * string coerces to `true`. `.default()` on this transform applies to
 * the OUTPUT type (`boolean`) per Zod 3 semantics, so use
 * `.default(false)` / `.default(true)`, NOT `.default("false")`.
 */
const trueFalseToggle = z
  .enum(["true", "false"])
  .transform((v) => v === "true");

/** Path parameter — Skill.id is a Prisma UUID. */
export const skillIdParam = z.object({
  id: z.string().uuid({ message: "id must be a valid UUID" }),
});

/** Path parameter — DELETE /api/clients/[id]/skills/[skillId] needs both. */
export const clientSkillIdParam = z.object({
  id: z.string().uuid({ message: "id must be a valid UUID" }),
  skillId: z.string().uuid({ message: "skillId must be a valid UUID" }),
});

/**
 * POST /api/skills payload.
 *
 * `name` + `version` are the natural key per SKILLS_SPEC.md; we
 * enforce them strictly so the unique constraint
 * `@@unique([name, version])` is satisfiable.
 */
export const createSkillSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(slugRegex, {
      message: "name must be lowercase kebab-case (a-z, 0-9, hyphens)",
    }),
  version: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(semverRegex, { message: "version must be semver" }),
  displayName: z.string().trim().min(1).max(255),
  description: z.string().trim().min(1).max(2_000),
  industry: z.string().trim().min(1).max(100).optional(),
  category: z.string().trim().min(1).max(100),
  /**
   * Raw SKILL.md text — including any YAML frontmatter and markdown
   * body. We don't parse it server-side; the dashboard renders it.
   * 500 KB cap is generous (most SKILL.md files are < 50 KB).
   */
  skillMd: z
    .string()
    .min(1, "skillMd cannot be empty")
    .max(500_000, "skillMd too large (max 500 KB)"),
  referenceFiles: z.array(referenceFileSchema).max(100).default([]),
  scriptFiles: z.array(scriptFileSchema).max(50).default([]),
  license: z.string().trim().max(100).optional(),
  compatibility: z.string().trim().max(500).optional(),
  changelog: z.string().trim().max(2_000).optional(),
  isPublished: z.boolean().default(false),
});

/**
 * PATCH /api/skills/[id] payload.
 *
 * Per TASKS T8.4 ("version bump on update"), updating a Skill MUST
 * bump its version. Operators can edit any other field in the same
 * request — but a request that only changes `version` with no other
 * field is ambiguous (probably a typo) and the refine below rejects
 * it.
 *
 * `name` is immutable — rename means "create a new Skill + soft-
 * archive the old". Operators should use POST for renames.
 */
export const updateSkillSchema = z
  .object({
    version: z
      .string()
      .trim()
      .min(1)
      .max(20)
      .regex(semverRegex, { message: "version must be semver" }),
    displayName: z.string().trim().min(1).max(255).optional(),
    description: z.string().trim().min(1).max(2_000).optional(),
    industry: z.string().trim().min(1).max(100).optional(),
    category: z.string().trim().min(1).max(100).optional(),
    skillMd: z
      .string()
      .min(1)
      .max(500_000, "skillMd too large (max 500 KB)")
      .optional(),
    referenceFiles: z.array(referenceFileSchema).max(100).optional(),
    scriptFiles: z.array(scriptFileSchema).max(50).optional(),
    license: z.string().trim().max(100).optional(),
    compatibility: z.string().trim().max(500).optional(),
    changelog: z.string().trim().max(2_000).optional(),
    isPublished: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 1, {
    message:
      "PATCH must include version + at least one other field (see SKILLS_SPEC — every version bump carries changes)",
  });

/**
 * GET /api/skills query. `isPublished` accepts URL-encoded "true" /
 * "false" via Zod coercion. `search` does a case-insensitive LIKE on
 * `name` / `displayName` — Phase 11 will add an indexed tsvector here.
 */
export const listSkillsQuerySchema = z.object({
  category: z.string().trim().min(1).max(100).optional(),
  industry: z.string().trim().min(1).max(100).optional(),
  isPublished: trueFalseToggle.optional(),
  search: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

/**
 * GET /api/clients/[id]/skills query — `includeInactive=true` lists
 * assignments the operator has previously unassigned (audit trail).
 * Default is active-only.
 */
export const listSkillsQuerySchemaForClient = z.object({
  includeInactive: trueFalseToggle.default(false),
});

/**
 * POST /api/clients/[id]/skills payload.
 *
 * `config` is the per-client override for the skill (skillMd lives
 * on the Skill; config augments per-client state). Stored in
 * `client_skills.config`.
 */
export const assignSkillBodySchema = z.object({
  skillId: z.string().uuid({ message: "skillId must be a valid UUID" }),
  config: z.record(z.string(), z.unknown()).optional(),
});
