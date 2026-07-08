# SKILLS_SPEC.md: Reusable Skill Specification Template

> **Standard:** [agentskills.io](https://agentskills.io/specification)  
> **Last Updated:** 2026-07-08

---

## 1. Overview

This document defines a **reusable template** for cataloging, designing, and documenting AI agent skills across any client and industry. It is not the final skill content itself — it is the **specification format** that agency developers use to:

1. **Catalog** skill requirements during client onboarding
2. **Design** new skills before writing `SKILL.md` files
3. **Track** which skills are assigned to which clients
4. **Ensure consistency** across all client deployments

---

## 2. Skill Catalog Matrix

Use this table format to inventory skills needed for each client. One row per skill per client.

| # | Client | Skill Name | Category | Trigger / When to Use | Tool(s) Called | Industry | Priority | Status |
|---|--------|-----------|----------|----------------------|----------------|----------|----------|--------|
| 1 | Acme Realty | `faq-property` | FAQ | User asks about property listings, pricing, or availability | Property DB (MCP) | Real Estate | P0 | Designed |
| 2 | Acme Realty | `schedule-viewing` | Scheduling | User wants to book a property viewing | Calendar (MCP), Email | Real Estate | P0 | To Do |
| 3 | Acme Realty | `lead-qualification` | Qualification | New user initiates conversation | CRM (MCP), Forms | Real Estate | P1 | To Do |
| 4 | Acme Realty | `follow-up-inquiry` | Follow-up | 24 hours after first contact with no booking | Email/SMS, Scheduler | Real Estate | P2 | To Do |
| 5 | Acme Realty | `escalate-human` | Escalation | User is frustrated or asks for a human agent | Notification (Slack/SMS) | Real Estate | P0 | To Do |

### Column Definitions

| Column | Description | Example Values |
|--------|-------------|---------------|
| **#** | Sequential number | 1, 2, 3... |
| **Client** | Client business name | Acme Realty, MediCare Clinic |
| **Skill Name** | Machine-friendly name (lowercase, hyphens, max 64 chars) | `faq-property`, `schedule-appointment` |
| **Category** | Functional category | FAQ, Scheduling, Qualification, Follow-up, Escalation, Custom |
| **Trigger / When to Use** | When the agent should invoke this skill | Natural language description of trigger conditions |
| **Tool(s) Called** | MCP servers or external APIs the skill uses | Property DB (MCP), Calendar (MCP), Email API, CRM (MCP) |
| **Industry** | Target industry (use `Generic` if cross-industry) | Real Estate, Healthcare, Legal, E-commerce, Generic |
| **Priority** | P0 (MVP), P1 (important), P2 (nice-to-have) | P0, P1, P2 |
| **Status** | Development status | To Do, Designing, In Progress, Designed, Testing, Deployed |

---

## 3. Skill Design Template (per skill)

When designing a new skill, complete this template before writing the `SKILL.md` file.

### 3.1 Skill Identity

```yaml
name: "faq-property"           # Lowercase, hyphens only, max 64 chars
display_name: "Property FAQ"   # Human-readable
version: "1.0.0"               # Semantic versioning
category: FAQ                  # FAQ | Scheduling | Qualification | Follow-up | Escalation | Custom
industry: Real Estate          # Target industry or "Generic"
license: "MIT"                 # License for the skill (if shared publicly)
```

### 3.2 Description

```yaml
description: >
  Answers frequently asked questions about property listings,
  pricing, availability, and neighborhood information for a
  real estate agency. Pulls data from the property database
  via MCP and formats responses conversationally.
  (Max 1024 characters)
```

### 3.3 Trigger Conditions

Describe **when** the agent should activate this skill:

- **Intent keywords:** "property", "listing", "price", "available", "neighborhood", "square footage", "bedroom", "bathroom"
- **User scenarios:**
  - "Tell me about available 3-bedroom properties under $500k"
  - "What's the price of 123 Main Street?"
  - "Is the property at 456 Oak Ave still available?"
  - "What amenities does the downtown condo have?"
- **Negative triggers (do NOT activate when):**
  - User is asking about something unrelated to property search
  - User wants to schedule a viewing (→ `schedule-viewing` skill)
  - User is making a complaint (→ `escalate-human` skill)

### 3.4 Tools Required

List all MCP servers and external APIs this skill needs:

| Tool | Type | Purpose | Required |
|------|------|---------|----------|
| Property Database MCP | MCP Server | Query property listings (search, filter, detail) | Yes |
| CRM MCP | MCP Server | Check if user exists in CRM (for personalization) | No |

### 3.5 Input/Output Schema

```yaml
input_schema:
  type: object
  properties:
    query:
      type: string
      description: "The user's question about properties"
    filters:
      type: object
      properties:
        property_type:
          type: string
          enum: [house, condo, apartment, townhouse, land]
        min_price:
          type: number
        max_price:
          type: number
        bedrooms:
          type: integer
        bathrooms:
          type: integer
        location:
          type: string

output_schema:
  type: object
  properties:
    answer:
      type: string
      description: "Conversational answer to the user's question"
    properties_found:
      type: array
      items:
        type: object
        properties:
          id: string
          address: string
          price: number
          bedrooms: integer
          bathrooms: integer
          square_feet: integer
          url: string
```

### 3.6 Example Interactions

```
User: "Do you have any 3-bedroom houses under $600k in the downtown area?"
Agent: [Activates faq-property skill]
       [Queries Property DB MCP with filters: beds=3, max_price=600000, area=downtown]
       [Receives 4 matching properties]
       [Formats response]
Agent: "Yes! We have 4 three-bedroom homes under $600k in the downtown area.
       The most affordable is 215 Pine Street at $425,000 — it's a recently
       renovated colonial with 3 beds, 2 baths, and 1,800 sq ft. The others
       range from $450k to $585k. Would you like details on any of these,
       or would you prefer to schedule a viewing?"
```

### 3.7 Error Handling

| Scenario | Behavior |
|----------|----------|
| Property DB MCP unavailable | Inform user: "I'm having trouble accessing our listings right now. Let me have an agent follow up with you." + trigger escalation |
| No matching properties | "I couldn't find any properties matching those criteria. Would you like to broaden your search?" |
| Ambiguous query | Ask clarifying question: "Are you looking for houses, condos, or apartments?" |
| Rate limited by DB | Queue and retry; inform user of delay |

### 3.8 Edge Cases

- User asks about a property by informal name ("the blue house on Elm Street") → attempt fuzzy matching
- Property was just sold/rented → inform user and suggest similar properties
- User asks about a competitor's listing → gracefully redirect to own listings
- Non-English queries → detect language, attempt translation, or escalate

### 3.9 Compatibility

```yaml
compatibility:
  runtime: "Hermes Agent v1.0+"
  mcp_servers:
    - "property-db-mcp v1.2+"
    - "crm-mcp v1.0+ (optional)"
  model_recommendations: "Claude 3.5 Sonnet or GPT-4o minimum for reliable tool calling"
  network: "Required (MCP servers + optional CRM API)"
```

---

## 4. Skill File Structure (agentskills.io format)

Each skill is stored as a directory following this structure:

```
skills/
└── faq-property/              # Directory name = skill name
    ├── SKILL.md               # Required: YAML frontmatter + markdown instructions
    ├── references/
    │   ├── property-schema.md # Database schema reference
    │   ├── neighborhood-map.json
    │   └── voice-tone.md      # Tone/voice guidelines for this skill
    ├── scripts/
    │   └── format-response.ts # Helper to format property listings
    └── assets/
        └── property-template.json  # Response template
```

### SKILL.md Template

```markdown
---
name: faq-property
description: >
  Answers frequently asked questions about property listings
  by querying the property database via MCP.
license: MIT
compatibility: Hermes Agent v1.0+, property-db-mcp v1.2+
metadata:
  category: FAQ
  industry: Real Estate
  version: 1.0.0
  author: Agency Name
---

# Property FAQ Skill

## When to Use
[Trigger conditions from section 3.3]

## Instructions
[Step-by-step from section 3.2-3.6]

## Tools
[Tool list from section 3.4]

## References
- [Property Database Schema](references/property-schema.md)
- [Voice & Tone Guidelines](references/voice-tone.md)
- [Response Template](assets/property-template.json)
```

---

## 5. Skill Lifecycle

```
┌──────────┐    ┌───────────┐    ┌──────────┐    ┌──────────┐    ┌────────────┐
│  To Do   │───▶│ Designing │───▶│  Testing  │───▶│ Deployed  │───▶│  Archived  │
└──────────┘    └───────────┘    └──────────┘    └──────────┘    └────────────┘
                     │                │               │               ▲
                     └────────────────┴───────────────┘               │
                            (iterate based on feedback)               │
                                                                      │
                                                    (version bumped, replaced)
```

| Stage | Actions |
|-------|---------|
| **To Do** | Identified during client onboarding; added to skill catalog |
| **Designing** | Developer fills out sections 3.1-3.9 of this template |
| **Testing** | Skill is tested with sample conversations; edge cases validated |
| **Deployed** | SKILL.md written, files structured, assigned to client, pushed to Hermes instance |
| **Archived** | Skill replaced by newer version or no longer needed; preserved for reference |

---

## 6. Skill Dependency Map (Example)

```
                    ┌────────────────┐
                    │  greet-user    │ (Generic, P0)
                    └───────┬────────┘
                            │ (all conversations start here)
                            ▼
              ┌─────────────────────────┐
              │  intent-router          │ (Generic, P0)
              │  Classifies user intent │
              └──────┬──────────────────┘
                     │
        ┌────────────┼────────────┬──────────────┐
        ▼            ▼            ▼              ▼
┌───────────┐ ┌───────────┐ ┌──────────┐ ┌──────────────┐
│faq-property│ │schedule-  │ │lead-     │ │escalate-     │
│           │ │viewing    │ │qualify   │ │human         │
└───────────┘ └───────────┘ └──────────┘ └──────────────┘
        │            │            │              │
        └────────────┴────────────┴──────────────┘
                            │
                            ▼
                    ┌───────────────┐
                    │ follow-up     │ (Generic, P2)
                    │ (24h trigger) │
                    └───────────────┘
```

---

## 7. Usage in Agent Gateway

Skills stored in the `skills` database table are:

1. **Deployed to Hermes containers** during provisioning — the gateway copies skill directories into the container's `/opt/data/skills/` volume
2. **Versioned** — when a skill is updated, affected client containers can be restarted to load the new version
3. **Tracked per client** — the `client_skills` junction table records which skills are active for each client
4. **Reusable across clients** — a single skill definition can be assigned to multiple clients with per-client configuration overrides in `client_skills.config`
