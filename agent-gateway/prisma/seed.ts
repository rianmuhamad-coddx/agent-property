/**
 * Prisma seed for Agent Gateway.
 *
 * Idempotent: every insert uses `upsert` against the entity's natural unique
 * key, so `npm run db:seed` is safe to run repeatedly without duplicating rows.
 *
 * What it creates (per TASKS.md T1.5):
 *   - 1 admin user        (admin@agency.com / password \"admin123!\")
 *   - 2 sample clients    (Acme Realty [pro] + Beta Tutoring [basic])
 *   - 2 API keys          (one per client, placeholders for keyHash)
 *   - 3 skills            (faq-bot 1.0.0, appointment-scheduler 1.0.0,
 *                          lead-qualifier 2.0.0)
 *   - 3 client_skills     (Acme ← faq-bot + lead-qualifier;
 *                          Beta ← appointment-scheduler)
 *
 * Cannot actually run this file until Phase 1 ↔ Docker is up
 * (see scripts.docker:up). Once Postgres is reachable (`docker compose up -d
 * postgres`), run:
 *
 *     npm run db:push       # sync schema → database
 *     npm run db:seed       # execute this file
 *
 * Default admin password is intentionally weak. Phase 2 (T2.1) will require
 * the operator to rotate it on first login.
 */

import { PrismaClient, Tier, ClientStatus, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function seedUsers(): Promise<void> {
  const passwordHash = await bcrypt.hash("admin123!", 10);
  const admin = await prisma.user.upsert({
    where: { email: "admin@agency.com" },
    update: { passwordHash, role: UserRole.admin, isActive: true },
    create: {
      email: "admin@agency.com",
      name: "Admin User",
      passwordHash,
      role: UserRole.admin,
      isActive: true,
    },
  });
  console.log(`  ✓ user     ${admin.email}  (role=${admin.role})`);
}

async function seedClients(): Promise<{ acme: string; beta: string }> {
  const acme = await prisma.client.upsert({
    where: { slug: "acme-realty" },
    update: {},
    create: {
      name: "Acme Realty",
      slug: "acme-realty",
      industry: "real_estate",
      tier: Tier.pro,
      status: ClientStatus.active,
      contactName: "Patricia Vega",
      contactEmail: "ops@acmere.example",
      contactPhone: "+1-555-0100",
      timezone: "America/New_York",
    },
  });

  const beta = await prisma.client.upsert({
    where: { slug: "beta-tutoring" },
    update: {},
    create: {
      name: "Beta Tutoring",
      slug: "beta-tutoring",
      industry: "education",
      tier: Tier.basic,
      status: ClientStatus.active,
      contactName: "Rohan Mehta",
      contactEmail: "hello@betadata.example",
      contactPhone: "+44-20-7946-0958",
      timezone: "Europe/London",
    },
  });

  console.log(`  ✓ client   ${acme.name}  (slug=${acme.slug})`);
  console.log(`  ✓ client   ${beta.name}  (slug=${beta.slug})`);

  return { acme: acme.id, beta: beta.id };
}

async function seedApiKeys(clientIds: { acme: string; beta: string }): Promise<void> {
  // Phase 1 placeholder: `keyHash` is a known string. Phase 12 (T12.1)
  // replaces this with real SHA-256 hashes generated at runtime.
  const acme = await prisma.apiKey.upsert({
    where: { keyHash: "seed_hash_acme_placeholder_v1" },
    update: {},
    create: {
      clientId: clientIds.acme,
      name: "Development",
      keyPrefix: "agw_test",
      keyHash: "seed_hash_acme_placeholder_v1",
      scopes: ["chat"],
      rateLimitRpm: 100,
    },
  });

  const beta = await prisma.apiKey.upsert({
    where: { keyHash: "seed_hash_beta_placeholder_v1" },
    update: {},
    create: {
      clientId: clientIds.beta,
      name: "Development",
      keyPrefix: "agw_test",
      keyHash: "seed_hash_beta_placeholder_v1",
      scopes: ["chat"],
      rateLimitRpm: 60,
    },
  });

  console.log(`  ✓ api_key  ${acme.keyPrefix}…  (acme, ${acme.rateLimitRpm} rpm)`);
  console.log(`  ✓ api_key  ${beta.keyPrefix}…  (beta, ${beta.rateLimitRpm} rpm)`);
}

async function seedSkills(): Promise<{
  faq: string;
  scheduler: string;
  leadQual: string;
}> {
  const faq = await prisma.skill.upsert({
    where: { name_version: { name: "faq-bot", version: "1.0.0" } },
    update: {},
    create: {
      name: "faq-bot",
      displayName: "FAQ Bot",
      version: "1.0.0",
      description:
        "Answers common questions about products, pricing and availability by querying the client's `faqs` table.",
      category: "faq",
      industry: null,
      skillMd: [
        "---",
        "name: faq-bot",
        "description: \"Answers common FAQ questions from a Postgres table.\"",
        "version: 1.0.0",
        "license: MIT",
        "---",
        "",
        "# FAQ Bot",
        "",
        "When the user asks a question, query `faqs` for matching entries and reply with the best match.",
        "If no match is found, escalate to a human agent.",
      ].join("\n"),
      isPublished: true,
    },
  });

  const scheduler = await prisma.skill.upsert({
    where: { name_version: { name: "appointment-scheduler", version: "1.0.0" } },
    update: {},
    create: {
      name: "appointment-scheduler",
      displayName: "Appointment Scheduler",
      version: "1.0.0",
      description:
        "Books appointments into Google Calendar via MCP. Confirms with the user before creating the event.",
      category: "scheduling",
      industry: null,
      skillMd: [
        "---",
        "name: appointment-scheduler",
        "description: \"Books appointments via MCP-calendar integration.\"",
        "version: 1.0.0",
        "license: MIT",
        "---",
        "",
        "# Appointment Scheduler",
        "",
        "1. Collect service, preferred date, and timezone.",
        "2. Propose 3 slots within business hours.",
        "3. On confirm: call `mcp.cal.create_event(...)`.",
        "4. Send confirmation message with event link.",
      ].join("\n"),
      isPublished: true,
    },
  });

  const leadQual = await prisma.skill.upsert({
    where: { name_version: { name: "lead-qualifier", version: "2.0.0" } },
    update: {},
    create: {
      name: "lead-qualifier",
      displayName: "Lead Qualifier",
      version: "2.0.0",
      description:
        "Qualifies inbound leads via BANT (Budget, Authority, Need, Timeline). Hands qualified leads to the Scheduler skill.",
      category: "qualification",
      industry: null,
      skillMd: [
        "---",
        "name: lead-qualifier",
        "description: \"Qualifies inbound leads using BANT.\"",
        "version: 2.0.0",
        "license: MIT",
        "---",
        "",
        "# Lead Qualifier",
        "",
        "Probe each BANT axis. Once any 3 of 4 are met, emit `qualification.completed` and hand off to scheduler.",
      ].join("\n"),
      isPublished: true,
    },
  });

  console.log(`  ✓ skill    ${faq.name}  v${faq.version}`);
  console.log(`  ✓ skill    ${scheduler.name}  v${scheduler.version}`);
  console.log(`  ✓ skill    ${leadQual.name}  v${leadQual.version}`);

  return {
    faq: faq.id,
    scheduler: scheduler.id,
    leadQual: leadQual.id,
  };
}

async function seedClientSkills(
  clientIds: { acme: string; beta: string },
  skillIds: { faq: string; scheduler: string; leadQual: string },
): Promise<void> {
  const assignments: Array<{ clientId: string; skillId: string; label: string }> = [
    { clientId: clientIds.acme, skillId: skillIds.faq, label: "acme ← faq-bot" },
    { clientId: clientIds.acme, skillId: skillIds.leadQual, label: "acme ← lead-qualifier" },
    { clientId: clientIds.beta, skillId: skillIds.scheduler, label: "beta ← appointment-scheduler" },
  ];

  for (const a of assignments) {
    await prisma.clientSkill.upsert({
      where: { clientId_skillId: { clientId: a.clientId, skillId: a.skillId } },
      update: { isActive: true },
      create: { clientId: a.clientId, skillId: a.skillId, isActive: true },
    });
    console.log(`  ✓ assign   ${a.label}`);
  }
}

async function main(): Promise<void> {
  console.log("→ Seeding Agent Gateway database…\n");

  console.log("[ users ]");
  await seedUsers();

  console.log("\n[ clients ]");
  const clientIds = await seedClients();

  console.log("\n[ api_keys ]");
  await seedApiKeys(clientIds);

  console.log("\n[ skills ]");
  const skillIds = await seedSkills();

  console.log("\n[ client_skills ]");
  await seedClientSkills(clientIds, skillIds);

  console.log("\n🎉 Seed complete.");
}

main()
  .catch((error) => {
    console.error("✗ Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
