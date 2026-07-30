---
type: Standard
title: Code Style Standards
description: "Universal code-style conventions for TypeScript/React: readability, naming, structure."
tags: [standards, code-style]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/code-style.md
---

# Code Style Standards

**ADVISORY** — whole document, except the sections labelled below. Formatting itself is **MACHINE-ENFORCED** (`pnpm format:check`) and much of the TypeScript hygiene (no `any`, const-correctness) is **MACHINE-ENFORCED** (`pnpm lint`) via typescript-eslint strict-type-checked.

## General Principles

- Write code for humans first, machines second
- Prefer explicit over implicit
- Keep functions small and focused (50 lines is the advisory line —
  [`complexity.md`](complexity.md))
- Keep files focused (300 lines, same status)
- Use descriptive names -- code should read like prose

## Naming Conventions

| Element            | Convention             | Example               |
| ------------------ | ---------------------- | --------------------- |
| Files (components) | PascalCase             | `EntityCard.tsx`      |
| Files (utilities)  | camelCase              | `graphUtils.ts`       |
| Files (tests)      | Match source + `.test` | `EntityCard.test.tsx` |
| Components         | PascalCase             | `EntityCard`          |
| Functions          | camelCase              | `resolveLabel`        |
| Constants          | UPPER_SNAKE_CASE       | `DEFAULT_GRAPH_URI`   |
| Types/Interfaces   | PascalCase             | `EntityNode`          |
| CSS classes        | kebab-case             | `entity-card`         |

## TypeScript

**MACHINE-ENFORCED** (`pnpm typecheck`) for strict mode; the `any` ban is **MACHINE-ENFORCED** (`pnpm lint`). The interface-vs-type and export conventions are **ADVISORY**.

- Strict mode enabled (`"strict": true`)
- Prefer `interface` over `type` for object shapes
- Use `const` by default, `let` only when reassignment needed
- Never use `any` -- use `unknown` and narrow
- Export types alongside their implementations

## React

- Functional components only
- Props interface defined above component
- Destructure props in function signature
- Custom hooks for shared logic (`use` prefix)
- Co-locate tests and stories beside the source: `Foo.tsx`, `Foo.test.tsx`, `Foo.stories.tsx`

## TSDoc

All public functions, components, hooks, and types must have a TSDoc block.
Internal helpers may omit if name and types are self-evident.

```typescript
/**
 * Resolves the display label for a graph entity, falling back to the IRI fragment.
 *
 * @param entity - The entity node returned by the SPARQL query.
 * @param locale - BCP-47 language tag to prefer (e.g. "en").
 * @returns The preferred label string, never empty.
 */
export function resolveLabel(entity: EntityNode, locale: string): string {
  // ...
}
```

## File Structure

```
src/
├── app/                    # Next.js App Router — thin containers and route handlers
├── lib/                    # store queries, auth, sparql, schemas, export, chaos
└── ui/                     # atoms → molecules → organisms → templates → pages
```

Two rules here have lint teeth: routes may not import below `templates`, and `src` may
not import the seed JSON. See [`linting.md`](linting.md).

## Imports

Grouped React/Next, external, `@/`-internal, relative, then types. Convention — no rule
orders imports, so a reviewer may ask and the linter will not.

## Database models

Relational and quad state live in Postgres, reached through `pg` with parameterised SQL.
There is no ORM, deliberately: the store is per-slice queries, one per page need.

- Tables are `snake_case` plural (`audit_events`, `decision_log_entries`). Columns are
  `snake_case`. Primary keys are `id` unless a domain key is mandated.
- Every table carries `created_at` (server-default `now()`). Mutable tables also carry
  `updated_at`; append-only tables (audit/provenance — see
  [`audit-immutability.md`](audit-immutability.md)) MUST NOT carry `updated_at` — there are no
  updates.
- Timestamps are stored `timestamptz` and always UTC. Never store naive datetimes.
- Foreign keys are explicit, named, and indexed; declare `onDelete` intent. Do not rely on
  ORM-side cascade for audit/decision-log references — those rows must survive their parents.
- Never build SQL by string concatenation. Bound parameters only — and the same rule
  holds for SPARQL, where a query built from request text is the injection surface.

## Migrations

**ADVISORY** — the migration runner is forward-only; nothing runs a migrate-down cycle.

Every schema change ships as a migration. No schema drift; the database is whatever the
migrations produce, and `pnpm migrate` applies files in name order.

- **Applied migrations are immutable.** Roll forward with a new numbered file. Editing an
  applied file is caught: `_migration` stores a sha256 of each file and warns when one no
  longer matches what was applied.
- One migration per logical change; the filename says what it does.
- **Forward-only.** There are no down migrations. Local dev has `pnpm migrate --reset`
  (which refuses to run in production) and that is the whole recovery story.
- `pnpm schema:test` checks the resulting schema against what the app expects. It needs a
  live migrated database, so nothing runs it automatically.
