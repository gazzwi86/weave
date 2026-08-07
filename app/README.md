# Weave: the app

The Weave ontology-building workspace: a Next.js app that is UI, BFF and (later) MCP
endpoint in one container. Postgres serves every slice through `src/lib/store/`
(one purpose-built query per page need) behind a zod-validated BFF at `/api/v1/*`.
The generated OpenAPI document lives at `/api-docs`. Every displayed
number derives from the data the page renders, never hardcoded.

`../.SPEC.md` is the binding contract. `../docs/` explains why the system has this
shape. This file is how you run it.

## Stack

- **Next.js 16** (App Router, Turbopack, TypeScript strict) + **React 19**
- **Postgres** (`pgvector/pgvector`) via `pg`: quads, wiki pages, search, jobs,
  Better Auth tables. **oxigraph** (npm/WASM) in-process for SPARQL, projected from
  Postgres.
- **Better Auth**: email + password locally, Google and Microsoft when configured
- **Tailwind v4** CSS-first: design tokens in `src/ui/tokens.css` (`@theme`), mapping
  in `src/ui/TOKENS.md`
- **Storybook 10** (`@storybook/nextjs-vite`), dark canvas default, stories co-located
- **Vitest 4**: jsdom unit project + Storybook play-function tests in headless
  Chromium (`@storybook/addon-vitest`), v8 coverage
- **Playwright**: API contract, behavioural and visual suites in `e2e/`
- **ESLint 9 flat config**: `eslint-config-next` + `typescript-eslint`
  strict-type-checked + `eslint-plugin-sonarjs` (cognitive complexity ≤ 15) +
  `complexity` ≤ 15 + `eslint-plugin-storybook` + Prettier

## Commands

| Command                                | What                                                         |
| -------------------------------------- | ------------------------------------------------------------ |
| `pnpm dev`                             | Next.js dev server                                           |
| `pnpm migrate`                         | apply `migrations/*.sql` in order                            |
| `pnpm seed`                            | load `seed/data/*.json` into Postgres, plus demo accounts    |
| `pnpm schema:test`                     | schema self-check against a live migrated database           |
| `pnpm storybook`                       | Storybook on :6006                                           |
| `pnpm build` / `pnpm build-storybook`  | production builds                                            |
| `pnpm lint` / `pnpm format`            | ESLint / Prettier write                                      |
| `pnpm typecheck` / `pnpm format:check` | `tsc --noEmit` / Prettier check                              |
| `pnpm test` / `pnpm test:unit`         | full suite with coverage / jsdom project only                |
| `pnpm crap`                            | CRAP report (auto-runs coverage if missing)                  |
| `pnpm openapi` / `openapi:check`       | regenerate `public/openapi.json` / staleness check           |
| `pnpm gate`                            | the gate, see [Quality gates](#quality-gates)                |
| `pnpm e2e`                             | Playwright api + app projects against a running stack        |
| `pnpm e2e:visual` / `e2e:update`       | screenshot suite in the pinned container / refresh baselines |
| `pnpm semgrep`                         | Semgrep over the whole repo                                  |

## First run: set a secret before `docker compose up`

`cp .env.example .env` is not enough: the app refuses to boot in production without
`BETTER_AUTH_SECRET`, and the compose file deliberately has no default, so a stranger
cloning this repo gets `required variable BETTER_AUTH_SECRET is missing a value` rather
than a shared session-signing key baked into a public repo.

```bash
cp .env.example .env
printf 'BETTER_AUTH_SECRET=%s\n' "$(openssl rand -base64 32)" >> .env
docker compose up
```

The guard does not touch `pnpm dev`. It only fires under `NODE_ENV=production`, which
is what the container sets.

## Signing in to the demo

`pnpm seed` (and therefore `docker compose up`) creates one email/password account per
human member of `seed/data/members.json`, so a fresh stack is sign-in-able without
running the test suite first. Each one carries a real role, so signing in as a different
person is how you see RBAC behave.

| Email                     | Who                        | Role        |
| ------------------------- | -------------------------- | ----------- |
| `gareth@bellbird.coffee`  | Gareth Williams, Founder   | Owner       |
| `shelley@bellbird.coffee` | Shelley Hamer, Ops manager | Steward     |
| `matty@bellbird.coffee`   | Matty Young, Head barista  | Contributor |
| `jordan@bellbird.coffee`  | Jordan Barnard, Chef       | Reader      |
| `liam@bellbird.coffee`    | Liam Chapman, Accounts     | Reader      |

The password is `E2E_PASSWORD` if set, otherwise `bellbird-e2e-persona`, the same
default `e2e/personas.ts` uses, deliberately, so the E2E suite signs in as these
accounts rather than creating its own. **Local demo credentials only.** Any deployment
anyone can reach must set `E2E_PASSWORD` before seeding, or not seed accounts at all.

Seeding is idempotent: a second `pnpm seed` writes nothing and never churns a stored
password hash.

## Routes

All app screens live under `src/app/(workspace)/` (signed-in chrome) or
`src/app/(auth)/` (glass-card auth shell). `/` redirects to `/overview`. Every
`/api/v1/*` route except `health` requires a session. A role that lacks the capability
gets a 403 problem document and sees the control disabled with a reason, not hidden.

| Route                                                                               | Screen (template)                        | Notes                                                                                               |
| ----------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `/overview`                                                                         | OverviewTemplate                         | landing, stratum tiles → `/entities?kind=…`                                                         |
| `/explore`                                                                          | ExploreTemplate                          | `?select=<node id>` pre-selects + opens inspector                                                   |
| `/types`                                                                            | TypesTemplate                            |                                                                                                     |
| `/entities`                                                                         | EntitiesTemplate                         | `?kind=<kind id>` filter, server-side SCIM paging                                                   |
| `/ask`                                                                              | AskTemplate                              | needs a model key, shows a connect-key state                                                        |
| `/wiki`                                                                             | WikiTemplate                             | `?page=<path>` opens a page directly                                                                |
| `/glossary`                                                                         | GlossaryTemplate                         | terms + coverage panel                                                                              |
| `/versions`                                                                         | VersionsTemplate                         | proposals, triple diffs, merge                                                                      |
| `/rules` · `/axioms`                                                                | AxiomsTemplate                           | `?tab=checks\|derivations\|vocabulary\|questions`. `/governance` redirects here, kept for old links |
| `/import` · `/insights` · `/interviews`                                             | Import / Insights / Interviews templates | Tools group                                                                                         |
| `/activity` · `/activity/history` · `/activity/runs`                                | Activity templates                       | PROV-O ledger                                                                                       |
| `/notifications`                                                                    | NotificationsTemplate                    | rows navigate via the shared item-route map                                                         |
| `/settings` + `members` `notifications` `models` `billing` `integrations` `profile` | Settings templates                       | Members edits the real role                                                                         |
| `/sign-in` · `/sign-up` · `/check-email`                                            | Auth templates                           | Better Auth, outside the workspace chrome                                                           |
| `/api-docs`                                                                         | OpenAPI reader                           | reads `public/openapi.json`                                                                         |

Sidebar and rail wiring lives in one place:
`src/ui/templates/workspace-shell/workspaceNav.tsx`, which the chrome container
(`src/app/(workspace)/layout.tsx`) derives the active section, sidebar and breadcrumb
from. Add a screen there, not in the layout.

## Architecture rules

1. **Containers only in `src/app/`.** Routes read params, hold state, derive numbers
   from the BFF response, and render ONE template from `@ui/templates` or `@ui/pages`.
   Machine-enforced: a `no-restricted-imports` rule in `eslint.config.mjs` blocks routes
   from importing atoms/molecules/organisms, and `pnpm lint` fails on it.
2. **Atomic layers** (`src/ui/`, alias `@ui/*`): `atoms → molecules → organisms →
templates → pages`. A layer imports only from layers below it, and there are no
   barrel files. Convention, checked in review.
3. **Data-derived numbers.** Every KPI, count and total comes from the same
   response the surrounding view renders. Convention, checked in review.

## How a screen gets built

1. Build it as a **template** (`src/ui/templates/FooTemplate.tsx`) with typed props for
   everything it shows.
2. Add a **page story** (`src/ui/pages/`) binding the template to realistic JSON. This
   is what gets design-reviewed in Storybook.
3. Add the **route** (`src/app/…/foo/page.tsx`) as a thin container: one query, three
   states: `LoadingPane`, `ErrorPane` fed the RFC 9457 problem document, and the
   template on success.

The reference pair is `src/app/(workspace)/layout.tsx` (chrome) plus
`src/app/(workspace)/explore/page.tsx` (page). Both are markup-free. Copy their shape.

Error states are real, not decorative: run `CHAOS=low pnpm dev`, reload `/explore` a few
times, and chaos-injected 500s render the problem document's `detail` with a chaos pill
and a working retry.

## Chaos

Env-driven fault injection wraps every `/api/v1/*` handler (`src/lib/chaos/`):

| env var              | effect                                                |
| -------------------- | ----------------------------------------------------- |
| `CHAOS=low\|high`    | fault mode (default `off`)                            |
| `CHAOS_SEED=<any>`   | deterministic fault sequence instead of `Math.random` |
| `CHAOS_MAX_DELAY_MS` | clamps injected sleeps, mainly for tests              |

`../.SPEC.md` §8 specifies rates and fault priority. `GET /api/v1/health` reports
the live mode, whether a seed exists, and the active rates. Hit it to confirm chaos is
on before chasing a "bug". `CHAOS=high pnpm dev` is the fastest way to eyeball the error
and loading panes. `CHAOS=low CHAOS_SEED=demo pnpm build && CHAOS=low CHAOS_SEED=demo
pnpm start` gives a reproducible sequence against a production build.

Health also reports projection `lag` and `diverged`. A diverged store answers 503: the
oxigraph projection is a derived read cache and a divergent one must not serve reads.

## Quality gates

`pnpm gate` = `format:check && prose && typecheck && lint && sast && test:unit &&
contract && audit`, cheapest first. First failure stops the chain. It is the same command CI runs
(plus the slow suites below).

- **crap**: `node scripts/crap.mjs`, threshold **30**, never raised: over the line
  means refactor or add tests. Score off a full `pnpm test` run. A filtered run
  understates coverage and inflates the score.
- **openapi:check**: fails if `public/openapi.json` is stale against the zod registry.
- Run repo-wide gates one process at a time. Concurrent `vitest run --coverage` runs
  clobber the shared `coverage/` directory and die during the coverage merge.

Not in `pnpm gate`, and where they do run:

| Gate                              | Runs in                                  |
| --------------------------------- | ---------------------------------------- |
| `pnpm semgrep`                    | CI (`.github/workflows/ci.yml`)          |
| `pnpm e2e` (api + app, incl. axe) | CI, against the compose stack            |
| `pnpm e2e:visual`                 | CI on arm64, pinned Playwright container |
| `pnpm schema:test`                | manually, needs a live migrated database |

Git hooks (`../.githooks`, wired by `core.hooksPath`) run the fast subset:
pre-commit scans the staged diff for credential shapes. Personal data patterns are
deliberately not matched: they false-positive on this repo's own seed data plus ESLint on staged files,
pre-commit also prose-lints staged markdown. pre-push runs `prose`, `lint`,
`typecheck` and `test:unit`. Everything slower lives in CI.
`WEAVE_SKIP_HOOKS=1` skips the slow hooks and `WEAVE_SKIP_SECRET_SCAN=1` skips the scan.
See `../docs/standards/secrets-scanning.md`.

## OpenAPI

Zod schemas under `src/lib/schemas/` **are** the contract. There is no separate OpenAPI
authoring. `registry.ts` binds each schema to a path. `scripts/openapi.mjs` emits
`public/openapi.json`, and `/api-docs` reads that same file.

When a route's shape changes: edit the zod schema (and `registry.ts` for a new route) →
`pnpm openapi` → commit the regenerated file. An **addition to the spec is a decision to
put to the user**, never a silent regeneration.

## Storybook

`pnpm storybook` (:6006) / `pnpm build-storybook`. Stories are co-located next to their
component across `src/ui/atoms|molecules|organisms|templates|pages`.
`@storybook/addon-vitest` runs every story's `play` function as a real Vitest test in
headless Chromium, so Storybook coverage feeds the same `pnpm test` and CRAP numbers.

Entrance keyframes start at `opacity:0`, so wrap any visibility assertion in a `play`
function in `waitFor`, or it races the animation and flakes.
