---
type: Contributing
title: Setup, dev and production
description: From clone to running app, plus the configuration a real deployment needs, env vars, model keys, agent tokens.
tags: [contributing, setup, deployment, configuration]
---

Everything here is repeatable from a fresh clone. If a step fails, that is a
bug in this page, open an issue.

## 1. Prerequisites

- Docker with Compose (the whole stack runs in containers).
- For the dev loop outside Docker: Node 24 and pnpm.

## 2. The ten-minute start

```bash
git clone <this-repo> && cd weave-mock
cp .env.example .env
openssl rand -base64 32     # paste the output into BETTER_AUTH_SECRET in .env
docker compose up --build
```

That starts five services:

| Service | Where | What |
| --- | --- | --- |
| app | <http://localhost:3001> | Weave itself (UI + API + MCP in one container) |
| db | localhost:5432 | Postgres (pgvector image), the only system of record |
| minio | localhost:9000 (console 9001) | S3-compatible storage, export tarballs only |
| mailpit | <http://localhost:8025> | Fake SMTP with a web inbox, catches every email |
| migrate + seed | one-shot | Run migrations, load the Bellbird demo data |

Open <http://localhost:3001>, sign up, confirm the email in Mailpit. **The
first account becomes the Owner**, every later account starts as a Reader
until the Owner promotes it (Settings → Members).

> Gotcha: `migrate` and `seed` build as separate images. After pulling
> changes, rebuild them too (`docker compose build app migrate seed`), or the
> app runs new code against an old schema.

## 3. The dev loop (outside Docker)

Run only the backing services in Docker and the app on your machine:

```bash
docker compose up db minio mailpit -d
cd app
pnpm install
pnpm dev        # Next.js dev server with Turbopack
```

Commands you will use constantly (all from `app/`, full list in
[app/README.md](../../app/README.md)):

- `pnpm gate`, the quality gate: format, typecheck, lint, security scan,
  unit tests, contract check, dependency audit. **This must pass before any
  PR.**
- `pnpm test:unit`, unit tests alone, fast. (`pnpm test` is the slow one: it adds the Storybook browser project and enforces the coverage floors.)
- `pnpm e2e`, Playwright against the running compose stack.
- `pnpm storybook`, the component workbench.

## 4. Connecting a model (AI features)

Weave ships with nothing connected. Every AI surface (Ask, Interviews, Import,
drift detection) stays paused with a "connect a key" message until a member
connects a provider under **Settings → Models** (`/settings/models`): Anthropic
or OpenAI by API key, or a base-URL provider (a local Ollama, a gateway) with no
key, where the endpoint is the credential boundary. Connecting probes the
provider and stores the models it listed; the high/fast tier pickers choose from
those, and every prompt asks for a tier rather than naming a model. A key is the
workspace's own: usage bills to it and `Settings → Billing` shows what the
workspace spent.

Local Ollama from the compose stack: connect `Ollama` with base URL
`http://host.docker.internal:11434/v1`, no key. The catalogue it returns is the
models installed on your machine.

This is deliberate (bring-your-own-key, `.SPEC.md` §7). Nothing in
development, tests or CI needs a key, the degraded state is a tested,
supported state, not an error.

### The model floor (~35B parameters)

Every Weave AI surface leans on tool calling for grounding: a model reads and
writes the graph through tools, not by inventing an answer from its own
weights. Eval evidence found this breaks below roughly 35B parameters:
models under ~15B in that run did not call a tool even once, and the failure
is silent. `qwen2.5-coder:14b`, for example, printed the tool-call JSON as
plain answer text instead of invoking anything, so the response still looked
like an answer, just an ungrounded one.

This is not an argument against local models. A capable local model on
capable hardware is fine, and connecting one costs nothing (§7 above). It is
sizing guidance: pick a model of about 35B parameters or larger, local or
hosted. Local options that clear it include Llama 3.3 70B and Qwen2.5 32B or
larger; smaller local models (7B-14B class) are the ones the eval evidence
saw fail. `Settings → Models` shows a quiet note beside a tier picker when
the selected model's measured parameter count is below the floor. See
`app/src/lib/ai/catalog.ts` (`FLOOR_PARAMS_B`) for how that measurement
works and why it stays silent rather than guesses when a provider
(including non-Ollama base-URL gateways) doesn't report a size.

## 5. Agent tokens and MCP

External agents (Claude Code, Claude Desktop) talk to Weave over MCP at
`/api/mcp`, authenticated by a `wvat_` bearer token a signed-in human mints:

```
POST /api/v1/agent-tokens        { "label": "My laptop (Claude Code)" }
```

The response shows the token **exactly once**, Weave stores only its SHA-256
hash. There is no settings screen for this yet, so mint it over the API while
signed in. Client configuration, the tool list and the "agents stage, humans
merge" rule live in [[mcp]].

## 6. Production configuration

The app is one container plus three externals (Postgres, SMTP, S3). Cloud
deployment changes env values and nothing else. `.env.example` documents every
variable inline, the short map:

| Variable | What to set in production |
| --- | --- |
| `DATABASE_URL` | A managed Postgres with the pgvector extension. |
| `BETTER_AUTH_SECRET` | Fresh `openssl rand -base64 32` per install. Signs every session. |
| `BETTER_AUTH_URL` | The deployment's public origin (`https://weave.example.com`). |
| `SMTP_URL` | A real SMTP relay, replaces Mailpit. |
| `S3_*` | A real bucket, replaces MinIO. Exports only, never live data. |
| `GOOGLE_*` / `MICROSOFT_*` | Optional OAuth apps. Leave empty and email + password still works. |

Build the image with the compose file's `app` target or `docker build` in
`app/`. Migrations run as their own one-shot container against the same
`DATABASE_URL`, before the app starts.

Model keys never go in env for production use, members connect them in the
UI, per workspace, so spend stays attributable.
