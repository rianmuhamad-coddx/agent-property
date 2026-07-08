# WIREFRAMES.md: Agent Gateway Dashboard — ASCII Mockups

> **Stack:** Next.js 15 (App Router) + shadcn/ui + Tailwind + Lucide icons
> **Audience:** Agency ops / admin staff (internal users, ~5–20 simultaneous)
> **Document type:** UI design reference for coding sessions
> **Last Updated:** 2026-07-08
> **See also:** `PRD.md` (FR-1 → FR-6), `ARCHITECTURE.md` (system layers), `SCHEMA.md` (data shapes), `TASKS.md` (Phase 9 implementation), `AGENTS.md` (code conventions)

---

## Table of Contents

1. [Design Principles](#1-design-principles)
2. [Shared Layout: Sidebar + Top Bar](#2-shared-layout-sidebar--top-bar)
3. [Page 1: Overview (`/dashboard`)](#3-page-1-overview-dashboard)
4. [Page 2: Client List (`/dashboard/clients`)](#4-page-2-client-list-dashboardclients)
5. [Page 3: Client Detail (`/dashboard/clients/[id]`)](#5-page-3-client-detail-dashboardclientsid)
6. [Page 4: Skills Library (`/dashboard/skills`)](#6-page-4-skills-library-dashboardskills)
7. [Page 5: Conversation Viewer (`/dashboard/conversations`)](#7-page-5-conversation-viewer-dashboardconversations)
8. [Cross-Document Reference Map](#8-cross-document-reference-map)
9. [Responsive Behavior](#9-responsive-behavior)
10. [Accessibility Checklist](#10-accessibility-checklist)

---

## 1. Design Principles

These five principles govern every page in the dashboard. They were derived from the operational nature of the tool (ops staff monitoring up to 50 active containers, not casual browsing).

| # | Principle | Implementation |
|---|-----------|----------------|
| **P-1** | **Compact density** | shadcn/ui default table padding; one row ≈ 40 px tall; metric cards are equal-height and side-by-side at ≥1280 px. |
| **P-2** | **Action hierarchy** | *Global* actions → top-right of page header · *Frequent* actions → inline icon buttons in tables · *Destructive* actions → hidden in `⋯` ellipsis menu. |
| **P-3** | **Status always visible** | Every client/instance name carries a status dot: 🟢 running · 🟡 provisioning/stopped · 🔴 error · ⚪ unknown. System Health banner aggregates this on Overview. |
| **P-4** | **Clickable rows** | On list pages, the entire row navigates to the detail view. Hover state highlights the row and reveals a `›` chevron in the last column. Keyboard: `Tab` to focus row, `Enter` to navigate. |
| **P-5** | **Tabs for complexity** | Pages with 4+ distinct concerns (Client Detail) use horizontal tabs. Each tab loads independently as a server component for fast Largest Contentful Paint. |

### Common UI Building Blocks

```
┌─────────────────────────────────────────────────┐
│  CARD (shadcn Card)                             │
│  ┌─ CardHeader ───────────────────────────────┐ │
│  │ Title                       [Action btn →] │ │
│  ├─ CardContent ──────────────────────────────┤ │
│  │ Body content                               │ │
│  └────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│  STATUS BADGE                                   │
│  [● Running]   [● Provisioning]   [● Error]     │
│  green dot     yellow dot         red dot       │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│  EMPTY STATE (centered)                         │
│                  🗂                              │
│           No clients yet                        │
│   Provision your first Hermes container to       │
│              begin.                             │
│          [+ New Client]                         │
└─────────────────────────────────────────────────┘
```

---

## 2. Shared Layout: Sidebar + Top Bar

Every page renders inside this two-zone shell.

### Desktop (≥ 1024 px)

```
┌──────────┬──────────────────────────────────────────────────────────────────────────┐
│          │  Agent Gateway             [🔔 3]  [Search… ⌘K]  [👤 Ops · ▾]          │
│  ▸ Logo  ├──────────────────────────────────────────────────────────────────────────┤
│          │                                                                          │
│  OVERVIEW│                  Main content area                                       │
│  CLIENTS│                   (page-specific mockups below)                          │
│  SKILLS  │                                                                          │
│ ╔═══════╗│                                                                          │
│ ║ CONVS ║│                                                                          │
│ ╚═══════╝│                                                                          │
│  USAGE   │                                                                          │
│  SETTING │                                                                          │
│ ────     │                                                                          │
│ + NEW    │                                                                          │
│  CLIENT  │                                                                          │
│          │                                                                          │
│ ● Healthy│                                                                          │
└──────────┴──────────────────────────────────────────────────────────────────────────┘
 250 px                flex-1
 fixed                 (10 px gutter)
```

**Sidebar contents (left, fixed 250 px):**

- **Logo** at top
- **Nav links:** Overview · Clients · Skills · Conversations · Usage · Settings
- **Active item:** bold + 4 px left accent bar in `--brand`
- **Global action:** `+ New Client` button pinned at the bottom
- **System health footer:** single line indicator — `● Healthy (49/50)` or `▲ 2 need attention`

**Top bar contents (right, 64 px tall):**

- Breadcrumb (left-aligned)
- Notifications bell with count
- Global search (⌘K opens command palette)
- User avatar dropdown → Profile, Switch role, Sign out

### Mobile (< 768 px)

- Sidebar collapses behind a hamburger button (top-left)
- Top bar drops the global search; search moves behind `⌘K` only
- System health footer moves into the top bar as a small chip

---

## 3. Page 1: Overview (`/dashboard`)

**Purpose:** At-a-glance operational health for agency staff who arrive first thing in the morning.
**Implements:** `TASKS.md` T9.1
**Data sources:** aggregate queries across `clients`, `hermes_instances`, `conversations`, `usage_logs` tables.

### Default state

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Overview                                          Last refreshed: 12s ago [↻]      │
├──────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                      │
│  ⚠  2 instances need attention  →   [View affected clients]                          │
│                                                                                      │
├──────────────────────────────────────────────────────────────────────────────────────┤
│  ┌─ TOTAL ──┐  ┌─ ACTIVE ─────┐  ┌─ CONVOS 24H ──┐  ┌─ TOKENS 24H ──┐               │
│  │ 50       │  │ 48 ● running │  │  1,247        │  │  3.4M         │               │
│  │ clients  │  │  1 ● stopped │  │  +12% vs yes  │  │  $87 spend    │  →             │
│  │ ↑ 3 new  │  │  1 ● error   │  │               │  │  this 24h     │               │
│  └──────────┘  └──────────────┘  └───────────────┘  └───────────────┘               │
│                                                                                      │
├──────────────────────────────────────────────────────────────────────────────────────┤
│  Container Health                          Recent Conversations         [View all →] │
│  ┌──────────────────────────┐            ┌──────────────────────────────────────┐  │
│  │ Client           Status  │            │ 10:42  Acme Realty   🟢 3 msgs  › │   │
│  │ ─────────────    ──────  │            │ 10:39  Beta Tutoring 🟢 8 msgs  › │   │
│  │ Acme Realty      ● Run   │            │ 10:35  Acme Realty   🟡 routed  › │   │
│  │ Beta Tutoring    ● Run   │            │ 10:31  Gamma Spa     ● err 1   › │   │
│  │ Gamma Spa        ● Err   │            │ 10:28  Delta Law     🟢 12 msgs › │   │
│  │ Delta Law        ● Run   │            │ 10:21  Acme Realty   🟢 1 msg   › │   │
│  │ …                   …    │            │ …                                       │   │
│  │ [Show all 50 →]          │            │                                       │   │
│  └──────────────────────────┘            └──────────────────────────────────────┘  │
│                                                                                      │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

**Decisions applied:**

- **P-3:** Alert banner is the first thing the eye lands on, with secondary action `View affected clients`.
- Metric cards use **equal height, 4-column grid** that collapses to 2×2 then 1×4 on smaller screens.
- Both lower panels are **clickable rows** (P-4) leading to Client Detail or Conversation Viewer.
- Container Health shows only the **first 5 + "Show all"** link (lazy load the rest).

### Empty state (no clients yet)

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Overview                                                                            │
├──────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                      │
│                              ┌─────────────────────┐                                │
│                              │        🤖           │                                │
│                              │                     │                                │
│                              │   No clients yet    │                                │
│                              │                     │                                │
│                              │  Provision your     │                                │
│                              │  first Hermes agent │                                │
│                              │  container to       │                                │
│                              │  begin.             │                                │
│                              │                     │                                │
│                              │  [+ New Client]     │                                │
│                              └─────────────────────┘                                │
│                                                                                      │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

### Loading state

- Metric cards show **skeleton bars** (60 % / 80 % width).
- Tables show 5 rows of **pulsing gray placeholders** (height = final row height).
- Skeleton disappears within ≤ 300 ms on Vercel Edge; otherwise after data hydrates.

### Error state (DB unavailable)

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Overview                                                                            │
├──────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                      │
│              ⚠   Unable to load dashboard data                                       │
│              The database connection failed.                                         │
│              [Retry]      [Check status page]                                        │
│                                                                                      │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Page 2: Client List (`/dashboard/clients`)

**Purpose:** Master table of all clients; primary navigation into per-client ops.
**Implements:** `TASKS.md` T9.2
**Table source:** `clients` LEFT JOIN `hermes_instances` LEFT JOIN latest `usage_logs`.

### Default state (compact, ≥20 rows)

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Clients                            [Search… ⌘K] [Industry ▾] [Tier ▾]  [+ New Client]│
├──────────────────────────────────────────────────────────────────────────────────────┤
│  ┌────────────────────────────────────────────────────────────────────────────────┐  │
│  │ NAME ▾          │ INDUSTRY │ TIER  │ STATUS       │ LAST ACTIVE │ COST MTD │ ›│  │
│  ├────────────────────────────────────────────────────────────────────────────────┤  │
│  │ ● Acme Realty   │ Real Est │ Pro   │ ● Running    │ 2 min ago   │ $42.10   │ ›│  │
│  │ ● Beta Tutor.   │ Education│ Basic │ ● Running    │ 5 min ago   │ $11.30   │ ›│  │
│  │ ● Gamma Spa     │ Wellness │ Pro   │ ⚠ Error      │ 14 min ago  │ $38.90   │ ›│  │
│  │ ● Delta Law     │ Legal    │ Basic │ ◐ Stopped    │ 1 day ago   │ $4.20    │ ›│  │
│  │ ● Epsilon Auto  │ Auto     │ Pro   │ ● Running    │ 30 min ago  │ $22.55   │ ›│  │
│  │ ● …                  …          …          …              …              …     │  │
│  ├────────────────────────────────────────────────────────────────────────────────┤  │
│  │ 50 clients total                                  [← 1 2 3 4 5 →]              │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

**Decisions applied:**

- **P-4:** Entire row is a `<Link>` → `/dashboard/clients/[id]`. Cursor `pointer`, hover background `bg-muted/50`, chevron `›` in last column.
- **P-2:** Only `+ New Client` is global (top-right). Row-level actions deliberately omitted to keep the table clean — they live on Client Detail.
- **P-3:** Status dot **anchored to the client name** so it survives horizontal scroll/wrap.
- Sticky table header; first column (name) is sticky-left so users can scan names while scrolling tiers.
- **Filters:** Industry dropdown (multi-select) + Tier dropdown (multi-select Basic/Pro/Enterprise). Active filters render as removable chips above the table.

### Empty state (fresh install)

Same empty-card pattern as Overview, primary CTA is `+ New Client`. No filter permutations shown yet — they appear once the table has data.

### Filtered-empty state (e.g., "Tier = Enterprise, 0 results")

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Clients                [Search…] [Industry ▾] [Enterprise ✕] [+ New Client]         │
├──────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                      │
│                            No clients match these filters                            │
│                            Try removing "Enterprise" or                              │
│                            [Clear all filters]                                       │
│                                                                                      │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

### Loading state

- 8–10 skeleton rows (40 px tall) with the same column widths.
- Skeletons preserve layout to prevent CLS as data hydrates.

### Error state (table query fails)

Inline alert above the table: `Could not load clients.` + `Retry` button. Does not tear down the whole page (so the user can still navigate via sidebar).

---

## 5. Page 3: Client Detail (`/dashboard/clients/[id]`)

**Purpose:** Single source of truth for one client — instance, skills, usage, recent conversations.
**Implements:** `TASKS.md` T9.3
**Tab structure:** Overview · Container · Skills · Usage · Conversations · Logs · Settings (7 tabs total).

### Page header (above the tabs)

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Clients › Acme Realty                                                               │
│                                                                                      │
│  ● Acme Realty                                          [⏸ Stop] [↻ Restart] [⋯]    │
│    Real Estate · Pro tier · Provisioned 2025-11-14                                    │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Status dot** beside the company name (P-3).
- Tier + provisioning date act as context below the name.
- **Frequent actions** (`Stop`, `Restart`) are inline buttons (P-2).
- **Destructive actions** (`Delete client`, `Destroy container`, `Rotate API key`) sit in the `⋯` menu and require a typed confirmation.

### Tab 1: Overview (default)

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  [Overview] [Container] [Skills] [Usage] [Conversations] [Logs] [Settings]           │
├──────────────────────────────────────────────────────────────────────────────────────┤
│  ┌─ INSTANCE ──────────────────┐  ┌─ USAGE 30D ──────────────────────────────────┐  │
│  │ Status     ● Running        │  │ Conversations        1,247                   │  │
│  │ Container  acme-realty-01b  │  │ Messages             8,431                   │  │
│  │ Image      hermes-agent:1.4 │  │ Tokens               3.4M                    │  │
│  │ Port       8124             │  │ Cost MTD             $87.20                  │  │
│  │ Started    2026-07-01 09:14 │  │                              [View usage →]  │  │
│  │ Uptime     7 days           │  └──────────────────────────────────────────────┘  │
│  └─────────────────────────────┘                                                     │
│                                                                                      │
│  ┌─ API KEYS ────────────────────────────────────────────────────────────────────┐   │
│  │ Name       Prefix           Created        Last used      [Action]            │   │
│  │ Production gw_live_aB3…     2025-11-14     12 min ago     [⋯]                │   │
│  │ Staging    gw_test_Xy9…     2026-02-03     5 days ago     [⋯]                │   │
│  │ [+ Create API key]                                                             │   │
│  └────────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                      │
│  ┌─ ASSIGNED SKILLS ─────────────────────────────────────────────────────────────┐  │
│  │ FAQ Bot            Active   v1.2   [Configure]                               │  │
│  │ Lead Qualifier     Active   v2.0   [Configure]                               │  │
│  │ Appointment Sched  Active   v1.0   [Configure]                               │  │
│  │ [+ Assign skill]                                                               │  │
│  └────────────────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

**Decisions applied:**

- **P-5:** Header is sticky; tabs scroll horizontally on narrow screens.
- Right column (Usage) is a narrow card; left column (Instance + API Keys) is the primary content.
- API key reveals **on demand only** — by default we show prefix `gw_live_aB3…`. Full key shown once after creation and never persisted in plaintext.
- Skill row is also clickable (drills into skill configuration modal/drawer).

### Tab 2: Container

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  [Overview] [Container●] [Skills] [Usage] [Conversations] [Logs] [Settings]           │
├──────────────────────────────────────────────────────────────────────────────────────┤
│  ┌─ CONTAINER ────────────────────────────────────────────────────────────────────┐  │
│  │ ID           acme-realty-01b                                                   │  │
│  │ Image        nousresearch/hermes-agent:1.4                                     │  │
│  │ Status       ● Running                          [⏸ Stop] [↻ Restart] [⋯]      │  │
│  │ Created      2026-07-01 09:14:22 UTC                                            │  │
│  │ Ports        8124 → 3000 (HTTP)                                                 │  │
│  │ Network      agent-net                                                         │  │
│  │ Volume       /var/lib/hermes/acme-realty → /skills                              │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                      │
│  ┌─ RESOURCE USAGE (last 1h) ─────────────────────────────────────────────────────┐  │
│  │  CPU  ███████████░░  72 %                                                       │  │
│  │  MEM  █████░░░░░░░░  340 MB / 512 MB                                            │  │
│  │  NET  ↓ 1.2 MB/s    ↑ 0.4 MB/s                                                  │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                      │
│  ┌─ CONFIGURATION (read-only YAML) ───────────────────────────────────────────────┐  │
│  │ model_provider: openrouter                                                     │  │
│  │ model: anthropic/claude-3.5-sonnet                                             │  │
│  │ skills_dir: /skills                                                            │  │
│  │ messaging:                                                                     │  │
│  │   whatsapp: enabled                                                            │  │
│  │ mcp_servers:                                                                   │  │
│  │   - postgres-acme: ...                                                         │  │
│  │ [Copy YAML]                                                                    │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

### Tab 3: Skills

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  [Overview] [Container] [Skills●] [Usage] [Conversations] [Logs] [Settings]           │
├──────────────────────────────────────────────────────────────────────────────────────┤
│  Skills assigned to Acme Realty                          [+ Assign skill from library]│
│                                                                                      │
│  ┌────────────────────────────────────────────────────────────────────────────────┐ │
│  │ SKILL              │ VERSION │ STATUS │ TRIGGERS      │ TOOL       │ [ACT]   │ │
│  ├────────────────────────────────────────────────────────────────────────────────┤ │
│  │ FAQ Bot            │ 1.2     │ ● Live │ "faq", "?"    │ pg_query   │ [⋯]     │ │
│  │ Lead Qualifier     │ 2.0     │ ● Live │ "interested"  │ crm_upsert │ [⋯]     │ │
│  │ Appointment Sched  │ 1.0     │ ◐ Test │ "book", "sch" │ cal_create │ [⋯]     │ │
│  │ Escalate Human     │ 1.0     │ ● Live │ "human", "ag" │ slack_post │ [⋯]     │ │
│  └────────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                      │
│  Skill detail panel (expandable row):                                                │
│  ┌────────────────────────────────────────────────────────────────────────────────┐ │
│  │ FAQ Bot v1.2 — Last edited 2026-03-04 by Maria                                  │ │
│  │ Description:  Answers common questions about property listings, pricing, ....    │ │
│  │ Triggers:     "faq", "?", "preguntas"                                           │ │
│  │ Tool called:  pg_query (SELECT FROM faqs WHERE ...)                            │ │
│  │ Sample:       [View test conversation →]                                        │ │
│  └────────────────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

**Decisions applied:**

- Table row click **expands inline** to show full skill spec rather than navigating away — keeps staff in context.
- Skill source is `skills` + `client_skills` join (per `SCHEMA.md`).

### Tab 4: Usage & Cost

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  [Overview] [Container] [Skills] [Usage●] [Conversations] [Logs] [Settings]           │
├──────────────────────────────────────────────────────────────────────────────────────┤
│  Time range: [Last 30 days ▾]                  [Export CSV ⤓]                        │
│                                                                                      │
│  ┌─ USAGE OVER TIME ─────────────────────────────────────────────────────────────┐  │
│  │   ▁▂▃▅█▇▆▅▄▃▂▁▂▃▅█▇▆▅▄▃▂▁▂▃▅█▇▆▅▄▃▂▁                                       │  │
│  │   Jul 1 ─────────────────────────── Jul 31                                      │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                      │
│  ┌─ BREAKDOWN BY MODEL ──────────────────────────────────────────────────────────┐  │
│  │ anthropic/claude-3.5-sonnet      2.1M tok   $54.10                             │  │
│  │ openai/gpt-4o-mini               1.0M tok   $22.30                             │  │
│  │ google/gemini-2.0-flash          0.3M tok   $10.80                             │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                      │
│  ┌─ BREAKDOWN BY SKILL ──────────────────────────────────────────────────────────┐  │
│  │ Lead Qualifier     420 calls   $38.20                                          │  │
│  │ FAQ Bot            812 calls   $18.40                                          │  │
│  │ Appointment Sched  210 calls   $15.60                                          │  │
│  │ Escalate Human      60 calls   $ 4.90                                          │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

### Tab 5: Conversations (per-client thread list)

A list of conversations scoped to this client — each row links into the **Conversation Viewer**. Same row component as Page 5 but filtered to `client_id`.

### Tab 6: Logs (audit log)

Reverse-chronological event stream: container start/stop · API key created · skill assigned · config changed · user actions.

### Tab 7: Settings

- Display name, industry, tier
- Webhook URL (where Hermes posts conversation events)
- WhatsApp Business number
- Default model & provider
- Retention policy (days; defaults per tier)
- Danger zone (`Delete client`) — typed confirmation: type client name to enable.

### Empty / loading / error states

- **Empty (no API keys yet):** inline card with `+ Create API key` (no skeleton needed; form is self-explanatory).
- **Empty (no skills):** Same pattern with `+ Assign skill`.
- **Loading:** Tab shells render with skeletons; tab content streams in independently so switching tabs feels instant.
- **Error:** Tab-scoped alert banner; never tear down the page.

---

## 6. Page 4: Skills Library (`/dashboard/skills`)

**Purpose:** Authoring surface for **reusable skills** — the units that get assigned to multiple clients.
**Implements:** `TASKS.md` T9.4
**Data source:** `skills` table (system-wide library, not per-client assignments; those live on `client_skills`).

### Default state

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Skills Library                  [Search… ⌘K]   [Industry ▾]  [+ New Skill]         │
├──────────────────────────────────────────────────────────────────────────────────────┤
│  ┌────────────────────────────────────────────────────────────────────────────────┐  │
│  │ SKILL              │ INDUSTRY │ TRIGGER EXAMPLES       │ IN USE │ UPDATED │ ›│  │
│  ├────────────────────────────────────────────────────────────────────────────────┤  │
│  │ FAQ Bot            │ Any      │ "faq", "?", "ayuda"    │  12    │ 3 days  │ ›│  │
│  │ Lead Qualifier     │ Any      │ "interested", "send…"  │   9    │ 1 week  │ ›│  │
│  │ Appointment Sched  │ Any      │ "book", "schedule"     │   7    │ 2 weeks │ ›│  │
│  │ Property Match     │ Real Est │ "3-bedroom", "pool"    │   4    │ 4 days  │ ›│  │
│  │ Tuition Quote      │ Educ.    │ "fees", "cost"         │   3    │ 5 days  │ ›│  │
│  │ Legal Intake       │ Legal    │ "case", "consult"      │   2    │ 2 weeks │ ›│  │
│  │ Escalate Human     │ Any      │ "human", "agent"       │  18    │ 1 month │ ›│  │
│  │ …                       …           …                       …       …        │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                      │
│  Showing 7 of 24 skills                          [← 1 2 3 →]                         │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

### Skill editor (drawer, opens when clicking a row)

```
┌────────────────────────────────────────────────┐
│  Edit Skill: FAQ Bot                       [✕] │
│                                                │
│  Name        [ FAQ Bot                    ]    │
│  Slug        [ faq-bot                     ]    │
│  Industry    [ Any                          ▾]   │
│  Version     [ 1.2                          ]   │
│                                                │
│  Description (Markdown)                         │
│  ┌────────────────────────────────────────┐    │
│  │ Answers common questions about listings│   │
│  │ pricing, availability...                │   │
│  └────────────────────────────────────────┘    │
│                                                │
│  Trigger examples (one per line)                │
│  ┌────────────────────────────────────────┐    │
│  │ faq                                     │   │
│  │ ?                                       │   │
│  │ preguntas                               │   │
│  └────────────────────────────────────────┘    │
│                                                │
│  Tool called                                   │
│  [ pg_query (Postgres query)              ▾]   │
│  ┌────────────────────────────────────────┐    │
│  │ e.g. SELECT * FROM faqs WHERE ...       │   │
│  └────────────────────────────────────────┘    │
│                                                │
│  ┌──── SKILL.md preview ──────────────────┐    │
│  │ (rendered markdown of the file above)  │    │
│  └────────────────────────────────────────┘    │
│                                                │
│        [Cancel]   [Save draft]   [Publish]      │
└────────────────────────────────────────────────┘
```

### Empty / loading / error states

- **Empty library:** centered card with `+ New Skill` and a 30-second primer modal ("What is a skill?").
- **Filtered empty:** "No skills match these filters" + `Clear filters`.
- **Loading:** skeleton table rows.
- **Error:** inline alert above table; editor drawer uses toast on save failure (`Skill save failed — retry`).

---

## 7. Page 5: Conversation Viewer (`/dashboard/conversations`)

**Purpose:** Read-only inspector of WhatsApp/web conversations handled by per-client Hermes instances.
**Implements:** `TASKS.md` T9.5
**Data sources:** `conversations`, `messages`, `clients` tables; optionally full message payloads from `webhook_events`.

### Layout: two panes (master-detail)

```
┌─────────────────────────────────────────────┬─────────────────────────────────────────┐
│  Conversations                              │  Conversation #C-8472                   │
│  [Client ▾] [Channel ▾] [Status ▾]          │  Acme Realty · WhatsApp · 2026-07-08    │
│  [Search…]                                  │  ● active    [⋮ Mark resolved] [⤓ Exp]  │
│                                             ├─────────────────────────────────────────┤
│  ┌─────────────────────────────────────┐    │                                         │
│  │ 🟢 Acme · #C-8472   active   10:42  ›│    │   10:42 👤 "Hi, do you have 3-bed in    │
│  │ 🟡 Beta · #C-8465   routed    10:39 ›│    │         San Isidro?"                     │
│  │ 🟢 Acme · #C-8461   resolved  10:35 ›│    │                                         │
│  │ 🔴 Gamma· #C-8455   error     10:31 ›│    │   10:42 🤖 "Yes! I have 3 options.     │
│  │ 🟢 Acme · #C-8450   resolved  10:28 ›│    │         Which budget range works for    │
│  │ 🟢 Delta· #C-8441   resolved  10:21 ›│    │         you?"                           │
│  │ …                                     │    │                                         │
│  └─────────────────────────────────────┘    │   10:43 👤 "Around $250k"                 │
│                                             │                                         │
│                                             │   10:43 🤖 "Great. Here are 3 match…    │
│                                             │         [3 listings attached]           │
│                                             │         Would you like to schedule a    │
│                                             │         viewing?"                        │
│                                             │                                         │
│                                             │   10:44 ┌──────────────────────────┐   │
│                                             │         │🤖 tool call: pg_listings │   │
│                                             │         │ returned 3 results      │   │
│                                             │         └──────────────────────────┘   │
│                                             │                                         │
│                                             │   ⚠  Inactive 5 min — [Take over]      │
├─────────────────────────────────────────────┴─────────────────────────────────────────┤
│  [Reassign to skill]   [Inject message ⌘E]                       [View metrics ↗]     │
└──────────────────────────────────────────────────────────────────────────────────┘
 380 px (scrollable list)              flex-1 (scrollable message thread)
```

**Decisions applied:**

- **Two-pane master-detail** is the canonical pattern for chat ops tools (Intercom, Front, Zendesk). Reduces friction: staff never lose their list context when reading a thread.
- Left list rendered as **virtualized list** (handle 10k+ conversations without jank).
- **Status dot anchors each row** (P-3) so color-blindness-aware labels (`active`, `routed`, `error`) are also present.
- **Tool call messages** are rendered as distinct card-like bubbles (not just text) — they show *what* the agent did and are valuable for QA.
- **"Take over" button** appears only when the conversation is idle ≥ 5 min and `routed = human` is true — this is the escalation runway.

### Filtered-empty / error states

- Same patterns as Client List.
- **Empty conversations across all clients:** large onboarding card "No messages ingested yet — connect a WhatsApp number to begin."

### Conversation metric drawer (right-slide)

```
┌────────────────────────────────────────────────┐
│  Conversation #C-8472 — Metrics             [✕] │
│                                                │
│  Duration        4 min 12 sec                  │
│  Messages        6 (3 user, 3 assistant)       │
│  Tools called    2                             │
│  Tokens          1,840                         │
│  Cost            $0.04                         │
│  Skill engaged   FAQ Bot, Lead Qualifier       │
│  Outcome         Qualified → Scheduler invite  │
│                                                │
│  Raw webhook payload (JSON)                    │
│  ┌────────────────────────────────────────┐    │
│  │ { "event": "message:in", ... }         │   │
│  └────────────────────────────────────────┘    │
└────────────────────────────────────────────────┘
```

---

## 8. Cross-Document Reference Map

| Wireframe       | Implements PRD FR  | Reads tables (SCHEMA.md)        | References TASKS.md |
|-----------------|--------------------|---------------------------------|---------------------|
| Overview        | FR-6, FR-7         | clients, hermes_instances, conversations, usage_logs | T9.1 |
| Client List     | FR-1, FR-2, FR-6   | clients, hermes_instances       | T9.2 |
| Client Detail   | FR-2, FR-3, FR-4, FR-7 | all client-scoped tables   | T9.3 |
| Skills Library  | FR-5               | skills, client_skills          | T9.4 |
| Conversation Viewer | FR-7, FR-8     | conversations, messages, webhook_events, clients | T9.5 |

**FR → wireframe quick lookup:**

- FR-1 *Authenticate dashboard users* → sidebar `Sign out` action (Shared Layout)
- FR-2 *CRUD clients* → Client List + Client Detail (Tabs: Overview, Settings)
- FR-3 *Provision/teardown containers* → Client Detail ▸ Container tab + `⋯` menu
- FR-4 *Manage skills* → Skills Library + Client Detail ▸ Skills tab
- FR-5 *Reusable skill catalog* → Skills Library as the single source
- FR-6 *Per-client auth & routing* → Client Detail ▸ API Keys panel
- FR-7 *Log conversations* → Conversation Viewer + per-client Observations tab
- FR-8 *Cost/usage tracking* → Client Detail ▸ Usage tab + Overview cards

---

## 9. Responsive Behavior

| Breakpoint | Width       | Layout changes                                                |
|------------|-------------|---------------------------------------------------------------|
| `xs`       | < 640 px    | Sidebar collapses to hamburger; tabs scroll horizontally; tables become "card list" (each row → full card stacked). |
| `sm`       | 640–768 px  | Sidebar still hamburger; tables still card-list; metric cards 2×2. |
| `md`       | 768–1024 px | Sidebar returns (icons only, 60 px wide); tables start to be tables again on Overview. |
| `lg`       | 1024–1280 px| Full sidebar (250 px) with labels; full tables; 4 metric cards. |
| `xl`       | ≥ 1280 px   | Two-pane conversation view stack side-by-side at full width. |

**Critical responsive rules:**

1. **Tables never horizontal-scroll for > 1 viewport width.** When they're about to, switch to card-list.
2. **Master-detail always stacks on mobile.** Conversation Viewer's master pane sits *above* the detail pane and a `← back` link replaces `↗` actions.
3. **Tab bars scroll horizontally**, not wrap (more compact, predictable).
4. **Modals/drawers go full-screen** on `xs`–`sm`.

---

## 10. Accessibility Checklist

Per WCAG 2.1 AA, applied across all wireframes:

- [x] Color is **never the only status indicator** — every 🟢/🟡/🔴 dot is paired with a text label (`Running` / `Provisioning` / `Error`).
- [x] Focus rings visible on all interactive elements (shadcn/ui default).
- [x] All form fields have associated `<label>` elements (not placeholder-only).
- [x] Tables have headers (`<th>` with `scope="col"`) for screen readers.
- [x] Clickable rows expose `role="link"` and visible hover/focus states.
- [x] Keyboard nav: `Tab` through every interactive element; `Enter` activates rows; `Esc` closes drawers/modals.
- [x] Modal open traps focus inside; restores focus to trigger on close.
- [x] Color contrast ≥ 4.5:1 for text, ≥ 3:1 for large text and iconography.
- [x] `prefers-reduced-motion` honored: skeletons pulse less aggressively, drawer slides removed.
- [x] All status pills have `aria-label="Status: Running"`-equivalents (icon + label, not color-only).

---

## Document Status

- ✅ Shared layout defined
- ✅ All 5 pages wireframed (default + empty + loading + error)
- ✅ State variants specified for every page
- ✅ Responsive breakpoints defined
- ✅ Accessibility checklist applied
- ✅ Cross-document references wired (PRD FRs, SCHEMA tables, TASKS phases)

> Companion to: `PRD.md` · `ARCHITECTURE.md` · `SCHEMA.md` · `TASKS.md` · `SKILLS_SPEC.md` · `AGENTS.md`
