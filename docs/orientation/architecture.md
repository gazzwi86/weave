---
type: Orientation
title: Architecture
description: How Weave is built — the modular monolith, the Postgres system of record, and why the alternatives were rejected.
tags: [orientation, architecture, infrastructure]
---

This page is about _how_ Weave is put together and _why_ each piece was picked over
its alternatives. See [[what-is-weave]] for what the product does, and
[[semantic-foundation]] for the graph model these choices exist to serve.

## 1. Shape: one modular monolith

Weave ships as **one cloud-agnostic container**: a Next.js app (UI + BFF route
handlers + an MCP endpoint) with a pg-boss worker running in-process. That's it —
no separate API service, no message broker, no sidecar for background jobs.

The BFF _is_ the API gateway. There is no gateway product in front of it. AWS API
Gateway was considered and rejected on merit, not cost: it doesn't support
server-sent events, and Weave's AI surfaces (ingest progress, interview sessions,
NL→SPARQL streaming) need SSE with long-lived connections.

This is a **modular monolith**, not a "big ball of mud" — the internal seams are
real. The BFF contract defines three tiers:

| Tier      | Status | Scope                                                                                                  |
| --------- | ------ | ------------------------------------------------------------------------------------------------------ |
| BFF       | built  | `/api/v1/*` route handlers, one endpoint per page need                                                 |
| Tasks     | future | cross-resource orchestration — ingest scans, reasoning runs, publish pipelines, interviews, MCP writes |
| Resources | future | CRUD + light logic over the real store                                                                 |

The BFF is built and serves every slice from Postgres. When reasoning runs or ingest
jobs start starving the web process, Tasks splits into a second service behind the same
image; when the data layer needs to scale independently, Resources splits out. Both are
marked seams in the endpoint table today, not a redesign later — the BFF's contract does
not change when they land.

## 2. Exactly three externals

Local and cloud environments are kept in alignment by holding the number of
external dependencies to three:

| Env var                  | What it is                         | Local                         | Cloud (AWS)          |
| ------------------------ | ---------------------------------- | ----------------------------- | -------------------- |
| `DATABASE_URL`           | Postgres 16+ with pgvector         | `pgvector/pgvector` container | Aurora Serverless v2 |
| (S3-compatible endpoint) | object storage for export tarballs | MinIO                         | S3                   |
| `SMTP_URL`               | mail transport                     | Mailpit                       | Resend (over SMTP)   |

Nothing else crosses the local/cloud boundary. This is deliberate: every extra
external (a cache, a queue service, a search service, a secrets manager) is
another thing that behaves differently between a laptop and a cloud account, and
another thing a self-hosting customer has to stand up. Redis, LocalStack, and a
managed search service were all evaluated and rejected for exactly this reason —
see §6.

## 3. Postgres is the single system of record

Files are not live storage — Postgres is. A single Postgres instance holds:

- **SPOG quads** — an integer-dictionary-encoded quads table; the named-graph
  column doubles as the proposal-branch mechanism (a proposal is a named graph of
  pending changes, not a separate system).
- **Wiki pages** — markdown body plus frontmatter as `jsonb`.
- **Hybrid search** — pgvector embeddings + tsvector full-text, fused with
  reciprocal rank fusion (RRF) in SQL. No separate vector database.
- **pg-boss** — the job queue, as Postgres tables (no Redis).
- **Better Auth tables** — sessions, accounts, organizations.

The reason this matters beyond tidiness: **one transaction covers a mixed
graph-and-page proposal change.** A proposal in Weave can touch both RDF triples
and a wiki page body in the same reviewable unit. If those lived in two different
systems (say, quads in a graph database and pages in Postgres), that atomicity
would require a two-phase commit or an eventually-consistent reconciliation step.
Keeping everything in one Postgres instance means the proposal's write is a
single `BEGIN … COMMIT`, full stop.

## 4. SPARQL via in-process oxigraph

SPARQL 1.1 query/update is served by `oxigraph` (the npm/WASM build), running
**in-process** inside the same container — not a separate triple-store service.
The store is loaded into memory from Postgres at boot. Writes go **Postgres
first**, then get applied to the in-memory oxigraph store.

Known limits, stated plainly rather than glossed over:

- **Ceiling:** this scales to roughly millions of triples in memory. Past that,
  the plan is to move to an Oxigraph or Fuseki **server** container behind the
  same SPARQL client interface — the app code doesn't need to change, only the
  deployment topology.
- **Crash recovery — watermarked projection (`.SPEC.md` §7).** Postgres→oxigraph is a
  derived read cache and is **never authoritative**. Every committed change takes a
  monotonic version; the store replays anything past the version it last applied. A crash
  between the Postgres commit and the oxigraph apply self-heals on the next start, and a
  corrupted store can be dropped and rebuilt. `GET /api/v1/health` reports how far behind
  the store is, and answers **503 when the store has diverged** rather than serving reads
  from a store whose contents no longer follow from the log. Why the watermark lives where
  it does is argued in `app/src/lib/sparql/projection.ts`.

## 5. Files are an export artifact, not live storage

Nothing reads or writes RDF/TTL files at runtime. Instead, a **deterministic
serializer** runs per published version and emits:

- Turtle (TTL) per named graph, and
- the OKF markdown bundle,

packaged as a tarball to S3-compatible object storage. This tarball is the
**data-portability / walk-away guarantee**: a customer can take it and leave, or
diff two versions byte-for-byte because the serialization is deterministic
(sorted triples, stable ordering). It is a derived artifact, never the thing the
app queries against.

## 6. The BFF contract discipline

The API surface follows a fixed set of rules, all binding (do not alter without
revisiting the spec):

- **Vertical slice, not generic CRUD.** One endpoint per page need — e.g.
  `explore-graph`, `governance`, `proposals` each bundle exactly what one page
  renders. A second page with an overlapping-but-different shape gets its own
  endpoint rather than parameters mutating an existing one.
- **RFC 9457** `application/problem+json` for every non-2xx response, with a
  stable catalogue of type URIs (`validation-failed`, `not-found`, `conflict`,
  `internal`, `gateway-timeout`, …).
- **RFC 5988** Link-header pagination (`rel="first"/"last"/"next"/"prev"`,
  `X-Total-Count`) — navigation state lives in headers, not envelope wrapper
  objects.
- **RFC 7644** (SCIM-style) filtering — `filter=kind eq "task" and name co
"drink"` — with `eq`/`ne`/`co`/`sw`/`pr` operators only; `or`, grouping, and
  nested attributes are deliberately out of scope until a page needs them
  (YAGNI).
- **Idempotency keys** on mutations (`Idempotency-Key` header): first call
  stores the response against `route + key`; replays return the stored response
  and do not re-apply the change. AI-driven mutations get idempotency "by
  construction" instead — they always land as staged, reviewable proposal
  changes rather than direct writes.
- **Chaos monkey** — env-driven fault injection (`CHAOS=off|low|high`,
  `CHAOS_SEED`) wraps every route with a seeded, deterministic mix of timeouts,
  server errors, validation failures, and latency. Same seed → same fault
  sequence, so chaos behaviour is reproducible in tests and demos, not random
  flakiness.
- **zod schemas as the single source of truth.** `app/public/openapi.json` (OpenAPI
  3.1) is generated from the zod registry via zod v4's native `z.toJSONSchema` —
  no separate generator dependency to keep in sync. `pnpm openapi:check` fails the
  build if the committed spec drifts from the schemas.
- **The gate** (`pnpm gate`): format:check → typecheck → lint → sast (custom Semgrep
  rules) → unit tests → contract (OpenAPI freshness) → audit. CI runs the same command
  plus coverage floors, CRAP (threshold 30, never raised), community Semgrep, the E2E
  suite and the visual suite, nightly as well as on push. What runs where is in
  `docs/standards/git-workflow.md`.
- **Numbers rule (binding):** no denormalised counts anywhere. Every count,
  total, or percentage shown in the UI is computed from the same arrays the
  page renders, never stored redundantly and risked going stale.

## 7. Stack picks and rejected alternatives

| Concern             | Picked                                                                                                         | Rejected                                                                                                                                                                                            | Why                                                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth                | Better Auth (MIT, self-hosted, sessions in Postgres; organization plugin = workspaces; SSO plugin = OIDC/SAML) | Auth.js/NextAuth (team absorbed into Better Auth, now maintenance mode); Cognito (AWS lock-in, would fork auth for an Azure module, LocalStack Cognito is paid); WorkOS ($125/connection/mo); Clerk | Avoids a second auth system to maintain when Azure lands; SSO is free via plugin instead of a paid add-on                                                   |
| Email               | Resend behind a generic SMTP transport (nodemailer); Mailpit locally                                           | Direct Resend SDK integration                                                                                                                                                                       | Generic SMTP means self-hosters can point at anything; Resend's free tier is generous and it's just one more `SMTP_URL` swap                                |
| Compute (AWS)       | Fargate ARM + `cloudflared` sidecar (Cloudflare Tunnel — no ALB, no public IP)                                 | App Runner (120s request timeout kills SSE/MCP); Lightsail (instances = self-managed VM, or containers = too limited a PaaS); ALB (documented as the "enterprise-normal" option, not default)       | SSE and MCP need long-lived connections that App Runner's timeout breaks; cloudflared avoids paying for and managing a load balancer for a single container |
| Database (AWS)      | Aurora Serverless v2, scale-to-zero (pgvector supported)                                                       | Flat RDS as fallback only                                                                                                                                                                           | Scale-to-zero keeps idle cost near-zero while still being real Postgres with pgvector                                                                       |
| IaC                 | OpenTofu                                                                                                       | Terraform                                                                                                                                                                                           | Terraform re-licensed under BSL; OpenTofu is the OSS-license-aligned fork                                                                                   |
| Queue               | pg-boss (Postgres-backed)                                                                                      | Redis                                                                                                                                                                                               | One fewer external system; Postgres already the system of record                                                                                            |
| Local AWS emulation | MinIO (S3 only)                                                                                                | LocalStack                                                                                                                                                                                          | Only AWS API actually used is S3; LocalStack's free tier went non-commercial and Cognito is paid-tier there anyway                                          |

**Rough cost picture:** ~$9/mo idle on AWS, ~$15–25/mo at pilot scale (a handful
of workspaces). LLM spend is **BYO-key** — end users bring their own API key, so
model usage costs $0 to Weave itself.

## 8. Environments

| Environment              | Compute                           | Postgres                             | Storage        | Email              |
| ------------------------ | --------------------------------- | ------------------------------------ | -------------- | ------------------ |
| local / self-host        | docker-compose                    | `pgvector/pgvector` container        | MinIO          | Mailpit            |
| AWS (first cloud module) | Fargate ARM + cloudflared sidecar | Aurora Serverless v2 (scale-to-zero) | S3             | Resend (over SMTP) |
| Azure (deferred)         | Container Apps                    | Flexible Server B1ms                 | Blob (adapter) | Resend (over SMTP) |

Because the app only ever talks to the three externals in §2, adding Azure later
is purely a new OpenTofu module — zero application code changes.
