# Weave — React prototype

UI prototype of the Weave ontology-building workspace. All data comes from
Postgres via the store (`src/lib/store/`), served through a real in-process **BFF**
(`/api/v1/*`, zod-validated, OpenAPI at `/api-docs` — see `../.SPEC.md`), and
every displayed number is derived from that data (never hardcoded).

## Stack

- **Next.js 16** (App Router, Turbopack, TypeScript strict) + **React 19**
- **Tailwind v4** CSS-first — design tokens in `src/ui/tokens.css` (`@theme`),
  extracted from the HTML mock (`../refit-mock.html`); mapping in `src/ui/TOKENS.md`
- **Storybook 10** (`@storybook/nextjs-vite`), dark canvas default, stories co-located
- **Vitest 4** — jsdom unit project + Storybook play-function tests in headless
  Chromium (`@storybook/addon-vitest`), v8 coverage
- **ESLint 9 flat config**: `eslint-config-next` + `typescript-eslint`
  strict-type-checked + `eslint-plugin-sonarjs` (cognitive complexity ≤ 15) +
  `complexity` ≤ 15 + `eslint-plugin-storybook` + Prettier
- **CRAP score** (`scripts/crap.mjs`): per-function `CC² × (1 − coverage)³ + CC`
  from the vitest coverage JSON; fails over 30

## Commands

| Command                               | What                                                        |
| ------------------------------------- | ----------------------------------------------------------- |
| `pnpm dev`                            | Next.js dev server                                          |
| `pnpm storybook`                      | Storybook on :6006                                          |
| `pnpm build` / `pnpm build-storybook` | production builds                                           |
| `pnpm lint` / `pnpm format`           | ESLint / Prettier                                           |
| `pnpm test`                           | unit tests + story play tests, with coverage                |
| `pnpm crap`                           | CRAP report (auto-runs coverage if missing)                 |
| `pnpm openapi` / `openapi:check`      | regenerate `public/openapi.json` / CI-style staleness check |
| `pnpm quality`                        | lint + test + crap + openapi:check — the full gate          |

## Routes

All app screens live under `src/app/(workspace)/` (signed-in chrome) or
`src/app/(auth)/` (glass-card auth shell). `/` redirects to `/overview`.

| Route                                                                               | Screen (template)                        | Notes                                             |
| ----------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------- |
| `/overview`                                                                         | OverviewTemplate                         | landing; stratum tiles → `/entities?kind=…`       |
| `/explore`                                                                          | ExploreTemplate                          | `?select=<node id>` pre-selects + opens inspector |
| `/types`                                                                            | TypesTemplate                            |                                                   |
| `/entities`                                                                         | EntitiesTemplate                         | `?kind=<kind id>` filter; server-side SCIM paging |
| `/ask`                                                                              | AskTemplate                              |                                                   |
| `/wiki`                                                                             | WikiTemplate                             | `?page=<path>` opens a page directly              |
| `/glossary`                                                                         | GlossaryTemplate                         | terms + coverage panel                            |
| `/versions`                                                                         | VersionsTemplate                         |                                                   |
| `/governance`                                                                       | GovernanceTemplate                       | `?tab=docs\|statements\|rules` deep link          |
| `/import` · `/insights` · `/interviews`                                             | Import / Insights / Interviews templates | Tools group                                       |
| `/activity` · `/activity/history` · `/activity/runs`                                | Activity templates                       | Activity rail section                             |
| `/notifications`                                                                    | NotificationsTemplate                    | rows navigate via the shared item-route map       |
| `/settings` + `members` `notifications` `models` `billing` `integrations` `profile` | Settings templates                       | Settings rail section                             |
| `/sign-in` · `/sign-up` · `/check-email`                                            | Auth templates                           | outside the workspace chrome; mock auth only      |
| `/api-docs`                                                                         | OpenAPI reader                           | reads `public/openapi.json`                       |

Sidebar/rail wiring lives in one place:
`src/ui/templates/workspace-shell/workspaceNav.tsx` exports the nav configs
plus `ITEM_ROUTES` (sidebar-item id → route — the same ids notification
`link.sub` values use) and `itemIdForPath` (longest-route match, so
`/settings/members` highlights Members, not General). The chrome container
(`src/app/(workspace)/layout.tsx`) derives the rail section, sidebar, active
item and breadcrumb from the pathname via those exports.

## Architecture rules (lint-enforced where possible)

1. **Containers only in `src/app/`.** Routes read params, hold state, derive
   numbers from the BFF response, and render ONE template from `@ui/templates`
   or `@ui/pages`. A `no-restricted-imports` rule blocks routes from importing
   atoms/molecules/organisms directly.
2. **Data-derived numbers.** KPI tiles, counts, and metrics are computed from
   the same JSON the tables/graph render — one source of truth, no fake figures.
3. **Atomic layers** (`src/ui/`, alias `@ui/*`): `atoms → molecules → organisms
→ templates → pages`. A layer may only import from layers below it.
   Templates/pages are pure presentation: all data and handlers via typed props.

## How Storybook pages become Next pages

1. Build the screen as a **template** (`src/ui/templates/FooTemplate.tsx`) with
   typed props for everything it shows.
2. Add a **page story** (`src/ui/pages/`) binding the template to realistic
   mock JSON — this is what gets design-reviewed in Storybook.
3. Add the **route** (`src/app/…/foo/page.tsx`) as a thin container that
   derives the same props from the BFF response and renders the template.

`src/app/(workspace)/explore/page.tsx` → `ExploreTemplate` is the working example.

## The container reference pattern (Explore)

The explore route is the pattern-proof for "containers thin, views from
Storybook". Two containers, zero markup in either:

- **`src/app/(workspace)/layout.tsx`** — the chrome container. Client
  component: owns the TanStack `QueryClient`, fetches the notifications +
  members slices via the typed client (`api()` from `@/lib/api/client`),
  derives the unread count / day-bucketed flyout rows / breadcrumb, and
  renders the **`WorkspaceShell`** template
  (`src/ui/templates/workspace-shell/`) — which composes the real organisms:
  `AppShell` + `Rail` + `Sidebar` + `Topbar` + `ToastProvider`. Nav structure
  (rail sections, constitution sidebar) lives beside the template in
  `workspaceNav.tsx`; the same config drives the
  `Templates/WorkspaceShell` Storybook composition story.
- **`src/app/(workspace)/explore/page.tsx`** — the page container. One
  `useQuery` against `/api/v1/explore-graph`; renders exactly one template per
  state:
  - pending → `LoadingPane` (`src/ui/templates/async-panes/`)
  - error → `ErrorPane`, fed the **RFC 9457 problem+json** off the typed
    `ApiError` (status, title, detail, field errors, chaos indicator, retry
    via `refetch`)
  - success → `ExploreTemplate`, numbers taken from the response's derived
    `stats` block.

Error/timeout states are real, not decorative: run `CHAOS=low pnpm dev` (or
`CHAOS=low CHAOS_SEED=demo pnpm start` for a reproducible sequence) and
reload `/explore` a few times — chaos-injected 500s render the problem+json
detail with a `chaos` pill and a working retry. If the notifications slice
fails, the chrome degrades to an empty bell instead of erroring the page.

New screens copy this shape: template + story first, then a page container
with one query and the three-state render.

## Working with the app

Ops reference — dev loop, chaos, quality gates, OpenAPI, Storybook, CI.
See [Commands](#commands) above for the day-to-day script table.

### First run — set a secret before `docker compose up`

`cp .env.example .env` is not enough: the app refuses to boot in production without
`BETTER_AUTH_SECRET`, and the compose file deliberately has no default, so a stranger
cloning this repo gets `required variable BETTER_AUTH_SECRET is missing a value` rather
than a shared session-signing key baked into a public repo.

```bash
cp .env.example .env
printf 'BETTER_AUTH_SECRET=%s\n' "$(openssl rand -base64 32)" >> .env
docker compose up
```

`pnpm dev` is unaffected — the guard only fires under `NODE_ENV=production`, which is
what the container sets.

### Signing in to the demo

`pnpm seed` (and therefore `docker compose up`) creates one email/password account per
human member of `seed/data/members.json`, so a fresh stack is sign-in-able without
running the test suite first:

| Email                     | Who                                             | Password               |
| ------------------------- | ----------------------------------------------- | ---------------------- |
| `gareth@bellbird.coffee`  | Gareth Williams — Founder & GM, workspace admin | `bellbird-e2e-persona` |
| `matty@bellbird.coffee`   | Matty Young — head barista, modeller            | `bellbird-e2e-persona` |
| `shelley@bellbird.coffee` | Shelley Hamer — ops manager, modeller           | `bellbird-e2e-persona` |
| `jordan@bellbird.coffee`  | Jordan Barnard — accounts, reviewer             | `bellbird-e2e-persona` |
| `liam@bellbird.coffee`    | Liam Chapman — systems, reviewer                | `bellbird-e2e-persona` |

The password is `E2E_PASSWORD` if set, otherwise the literal above — the same default
`e2e/personas.ts` uses, deliberately, so the E2E suite finds these accounts and signs in
rather than creating its own. **Local demo credentials only.** Any deployment anyone can
reach must set `E2E_PASSWORD` before seeding, or not seed accounts at all.

Seeding is idempotent here too: an existing account is skipped before its password is
hashed, so a second `pnpm seed` writes nothing and never churns the stored hash.

### Chaos

The BFF (`src/lib/chaos/`, wraps every `/api/v1/*` handler via `withChaos`)
injects faults on a per-request roll:

| env var              | effect                                                                                |
| -------------------- | ------------------------------------------------------------------------------------- |
| `CHAOS=low\|high`    | fault mode (default `off` — unset or any other value)                                 |
| `CHAOS_SEED=<any>`   | deterministic fault sequence (seeded per-route call counter) instead of `Math.random` |
| `CHAOS_MAX_DELAY_MS` | clamps injected sleeps (latency + the 8s timeout hold) — mainly for tests             |

Rates per mode (checked against one of `timeout → server → validation →
latency`, in that priority order, first match wins):

| mode   | validation | server | timeout | latency | latency range |
| ------ | ---------- | ------ | ------- | ------- | ------------- |
| `low`  | 2%         | 3%     | 1%      | 10%     | 200–1200ms    |
| `high` | 8%         | 10%    | 5%      | 35%     | 200–4000ms    |

Every injected fault sets an `x-chaos: <fault>` response header
(`validation` / `server` / `timeout` / `latency;ms=<n>`) and, for
validation/server/timeout, an RFC 9457 problem+json body with `chaos: true`.
`GET /api/v1/health` reports the live mode, whether a seed is set, and the
active rates (`{ status, chaos: { mode, seeded, rates } }`) — hit it to
confirm chaos is actually on before chasing a "bug".

Demo recipes:

- **See an error pane**: `CHAOS=low CHAOS_SEED=demo pnpm dev`, open
  `/explore`, reload a few times — the seed makes the sequence reproducible
  but rates are still low (3% server, 1% timeout on that route's first few
  calls), so it may take several reloads, not exactly one.
- **Force it faster**: `CHAOS=high pnpm dev` — ~53% of requests hit some
  fault, easiest way to eyeball `ErrorPane` and `LoadingPane` states.
- **Reproducible sequence against a prod-style build**:
  `CHAOS=low CHAOS_SEED=demo pnpm build && CHAOS=low CHAOS_SEED=demo pnpm start`.

### Quality gates

`pnpm quality` = `pnpm lint && pnpm test && pnpm crap && pnpm openapi:check`,
run in that order — first failure stops the chain.

- **lint** — ESLint 9 flat config, see `eslint.config.mjs`: `eslint-config-next`
  - `typescript-eslint` strict-type-checked + `sonarjs` + `complexity` both
    capped at 15, plus the containers-only `no-restricted-imports` rule (only
    guardrail actually enforced by config — see Architecture rules below).
- **test** — `vitest run --coverage` (jsdom unit tests + Storybook play tests
  in headless Chromium via `@storybook/addon-vitest`), writes
  `coverage/coverage-final.json` (istanbul format).
- **crap** — `node scripts/crap.mjs`. Per function:
  `CRAP = CC² × (1 − coverage)³ + CC`, both CC (cyclomatic complexity) and
  coverage derived straight from the vitest coverage JSON (no separate AST
  pass — `ponytail` note in the script). If `coverage/coverage-final.json` is
  missing it auto-runs `vitest run --coverage` first. Fails (exit 1) if any
  function's CRAP exceeds `CRAP_MAX` (env override, default **30**); prints
  a full ranked table to stdout, worst-first — no file report.
  **Caveat**: coverage from a partial/filtered test run understates real
  coverage for untouched functions and inflates their CRAP score. Always
  score off a full `pnpm test` run, not a `vitest run --coverage <pattern>`
  subset.
  **Ops finding (serialized coverage runs)**: concurrent `vitest run
--coverage` invocations on this checkout clobber each other — every run
  cleans the shared `coverage/` tmp dir, so parallel runs die with ENOENT /
  "Invalid URL" during the coverage merge, and mid-run file edits from
  another writer flake the suite. Run repo-wide gates serialized, one
  process (and one agent) at a time.
- **openapi:check** — `node scripts/openapi.mjs --check`, fails if
  `public/openapi.json` is stale vs. the zod registry (see OpenAPI below).

Semgrep is not part of `pnpm quality` (no `.semgrep.yaml`, no CLI
dependency in `package.json`) — it was run manually as part of the stitch
pass: `semgrep 1.168.0` (`~/.local/bin`) over `src/` with
`p/typescript + p/react + p/security-audit` → 90 rules / 179 files / 0
findings. That's the invocation to pin if/when CI adopts it (see CI below).

### OpenAPI

Zod schemas under `src/lib/schemas/` **are** the contract — no separate
OpenAPI authoring. `src/lib/schemas/registry.ts` binds each schema to a path
via `ROUTES`; `scripts/openapi.mjs` walks that registry and emits
`public/openapi.json` using zod v4's native `z.toJSONSchema()` (draft
2020-12, which OpenAPI 3.1 consumes directly — no `zod-to-openapi` dep).
`/api-docs` (`src/app/api-docs/page.tsx`) reads that same generated file at
render time — a minimal dependency-free reader, not a full Swagger UI.

Workflow when a route's shape changes: edit the zod schema (and `registry.ts`
if it's a new route) → `pnpm openapi` to regenerate `public/openapi.json` →
commit the regenerated file. `pnpm openapi:check` (part of `pnpm quality`) is
the drift gate — it fails if the committed spec doesn't match what the
registry would generate right now.

### Storybook

`pnpm storybook` (:6006) / `pnpm build-storybook`. Stories are co-located
next to their component (`Foo.tsx` + `Foo.stories.tsx`) across
`src/ui/atoms|molecules|organisms|templates|pages`; `@storybook/addon-vitest`
runs every story's `play` function as a real Vitest test in headless
Chromium, so Storybook coverage feeds the same `pnpm test` / CRAP numbers.

Play-test pattern to know: entrance keyframes start at `opacity:0`, so any
visibility assertion in a `play` function must be wrapped in `waitFor` or it
races the animation and flakes.

### Architecture rules recap

Full detail in [Architecture rules](#architecture-rules-lint-enforced-where-possible)
above; short version, with what's actually machine-checked vs. convention:

- **Containers only in `src/app/`** — the one rule with real teeth
  (`no-restricted-imports` in `eslint.config.mjs`), blocking routes from
  importing `@ui/atoms|molecules|organisms` directly.
- **Atomic layers** (`atoms → molecules → organisms → templates → pages`)
  and **no barrel files** (`index.ts` re-exports) — conventions, not
  lint-enforced; followed throughout `src/ui/`.
- **Derived numbers** — every KPI/count on screen is computed from the same
  BFF response the surrounding view renders, never a hardcoded figure —
  also a convention, checked by review not lint.
- Reference implementation for "containers thin, everything else from
  Storybook": [The container reference pattern (Explore)](#the-container-reference-pattern-explore)
  above (`src/app/(workspace)/layout.tsx` + `.../explore/page.tsx`).

### CI

Not configured — there's no git repo in this working copy yet, so no
`.github/workflows` exists to run anything. When one lands, the pipeline
should just run what's already scripted, nothing new to invent:

1. `pnpm quality` (lint + test + crap + openapi:check)
2. `pnpm build`
3. `pnpm build-storybook`
4. Semgrep — `semgrep --config p/typescript --config p/react --config p/security-audit src/` (the invocation validated manually above)
5. `pnpm openapi:check` is already inside `pnpm quality` (step 1) — call out
   separately only if the pipeline wants it as its own failure-annotated step.
