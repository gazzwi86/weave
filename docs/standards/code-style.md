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
- Keep functions small and focused (max 50 lines)
- Keep files focused (max 300 lines)
- Use descriptive names -- code should read like prose

## Naming Conventions

| Element | Convention | Example |
|---------|-----------|---------|
| Files (components) | PascalCase | `EntityCard.tsx` |
| Files (utilities) | camelCase | `graphUtils.ts` |
| Files (tests) | Match source + `.test` | `EntityCard.test.tsx` |
| Components | PascalCase | `EntityCard` |
| Functions | camelCase | `resolveLabel` |
| Constants | UPPER_SNAKE_CASE | `DEFAULT_GRAPH_URI` |
| Types/Interfaces | PascalCase | `EntityNode` |
| CSS classes | kebab-case | `entity-card` |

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
- Collocate tests with source files in `__tests__/`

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
├── app/                    # Next.js App Router pages
├── components/             # Shared UI components
│   ├── ui/                # Base UI primitives
│   └── features/          # Feature-specific components
├── hooks/                  # Custom React hooks
├── lib/                    # Utilities, helpers, services
├── types/                  # Shared TypeScript types
└── styles/                 # Global styles
```

## Imports

Order (enforced by ESLint):

1. React/Next.js
2. External packages
3. Internal modules (`@/`)
4. Relative imports
5. Type imports

## Database models

Relational and quad state live in Postgres, accessed through the ORM's typed query builder.
These conventions gate every generated model.

- Tables are `snake_case` plural (`audit_events`, `decision_log_entries`). Columns are
  `snake_case`. Primary keys are `id` unless a domain key is mandated.
- Every table carries `created_at` (server-default `now()`). Mutable tables also carry
  `updated_at`; append-only tables (audit/provenance — see
  [`audit-immutability.md`](audit-immutability.md)) MUST NOT carry `updated_at` — there are no
  updates.
- Timestamps are stored `timestamptz` and always UTC. Never store naive datetimes.
- Foreign keys are explicit, named, and indexed; declare `onDelete` intent. Do not rely on
  ORM-side cascade for audit/decision-log references — those rows must survive their parents.
- Never build SQL by string concatenation; use bound parameters or the query builder's
  expression API (`security.md`: parameterised queries only).

## Migrations

**ADVISORY** — and one claim below is fictional: CI applies migrations (`pnpm migrate`) but does **not** run a migrate-down cycle, and the repo's migration runner has no rollback mechanism. Downgraded from a claimed gate (spec F3).

Every schema change ships as a migration. No schema drift; the database is whatever
the migrations produce.

- One migration per logical change.
- Migration messages are conventional-commit style (`add audit_events table`).
- Every migration has a working rollback. If a change is genuinely irreversible (e.g.
  installing an append-only trigger that data now depends on), the rollback step must throw
  with a one-line reason — never leave it as a silent no-op.
- Migrations are tested: CI runs the full migrate-up then migrate-down cycle on a
  throwaway database to prove both directions apply cleanly.
