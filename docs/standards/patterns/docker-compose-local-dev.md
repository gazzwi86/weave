---
type: Pattern
title: "Infra — local-dev stack: Postgres + MinIO + Mailpit (compose)"
description: "Golden docker-compose.yml for the app's inner loop: pgvector/pgvector Postgres (quads + pgvector + FTS + pg-boss, Aurora substitute), MinIO with a bucket-init one-shot (S3 substitute), Mailpit (SMTP substitute), a migrate one-shot built from the Dockerfile's migrator stage, and the app itself — each with a healthcheck and service_completed_successfully/service_healthy gating."
tags: [standards, patterns, infra, docker]
timestamp: 2026-07-25
resource: docs/standards/patterns/infra/docker-compose-local-dev.md
topic: infra
stack: docker
verification: "Matches the working docker-compose.yml at the repo root, read directly. python3 yaml.safe_load OK (valid YAML)."
---

# Infra local-dev stack: Postgres + MinIO + Mailpit (compose)

**ADVISORY**: reference pattern. No command enforces this document.

**Intent.** Stand up the app's inner-loop dependencies with a single `docker compose up`.
**`pgvector/pgvector`** is the one datastore, the local substitute for Aurora. Quads (loaded
into the in-process `oxigraph` store at app boot via the watermarked projection, see
[[architecture]] §4), `pgvector` embeddings, full-text search, and `pg-boss` job-queue tables
all live in this one Postgres instance. **MinIO** is the local substitute for S3 (export
tarball storage), with a one-shot `minio-init` service that creates the export bucket.

**Mailpit** is the local substitute for outbound SMTP. It captures the emails the app sends
(for example Better Auth magic links) and never actually delivers them.

A one-shot `migrate` service, built from the `migrator` stage of the app's own `Dockerfile`,
applies `app/migrations` before the app boots. There is no standalone RDF-store container:
SPARQL runs in-process via the `oxigraph` npm package inside the app container itself. Each
long-running service has a healthcheck. One-shot services gate downstream services via
`service_completed_successfully`. Each stateful service has a named volume so data survives
restarts.

This is the golden pattern: it mirrors the actual `docker-compose.yml` at the repo root
verbatim in shape. Treat that file as the source of truth if the two ever drift. Update this
doc to match it, not the other way round.

```yaml
name: weave

services:
  db:
    image: pgvector/pgvector:pg17
    environment:
      POSTGRES_USER: weave
      POSTGRES_PASSWORD: weave
      POSTGRES_DB: weave
    ports: ["5432:5432"]
    volumes: ["db-data:/var/lib/postgresql/data"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U weave -d weave"]
      interval: 5s
      timeout: 5s
      retries: 20

  minio:
    image: pgsty/minio:RELEASE.2026-08-04T00-00-00Z@sha256:b6bfe7239bfc83fb90d31612d9704d86039dd714f7904b3f1ad68f211e602372
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: weave
      MINIO_ROOT_PASSWORD: weavesecret
    ports: ["9000:9000", "9001:9001"]
    volumes: ["minio-data:/data"]
    healthcheck:
      test: ["CMD", "mc", "ready", "local"]
      interval: 5s
      timeout: 5s
      retries: 20

  # One-shot: creates the export bucket so the deterministic exporter has somewhere to land.
  minio-init:
    image: pgsty/mc:RELEASE.2026-12-26T00-00-00Z@sha256:20164e69395ae07edfb81e9a5160cda33e36e86cdfabba6f11b7c3b8e5b5c8af
    depends_on:
      minio: { condition: service_healthy }
    entrypoint: >
      sh -c "mc alias set local http://minio:9000 weave weavesecret &&
             mc mb --ignore-existing local/weave-exports"

  mailpit:
    image: axllent/mailpit:latest
    ports: ["1025:1025", "8025:8025"] # SMTP, web UI
    healthcheck:
      test: ["CMD", "/mailpit", "readyz"]
      interval: 5s
      timeout: 5s
      retries: 20

  # One-shot: applies app/migrations before the app boots. Built from the `migrator`
  # stage because the Next standalone runtime does not carry `pg` until app code
  # imports it — see app/Dockerfile.
  migrate:
    build:
      context: ./app
      target: migrator
    environment:
      DATABASE_URL: postgres://weave:weave@db:5432/weave
    depends_on:
      db: { condition: service_healthy }

  app:
    build:
      context: ./app
      target: runner
    environment:
      DATABASE_URL: postgres://weave:weave@db:5432/weave
      SMTP_URL: smtp://mailpit:1025
      S3_ENDPOINT: http://minio:9000
      S3_BUCKET: weave-exports
      S3_REGION: us-east-1
      S3_ACCESS_KEY_ID: weave
      S3_SECRET_ACCESS_KEY: weavesecret
      CHAOS: ${CHAOS:-off}
      CHAOS_SEED: ${CHAOS_SEED:-}
    ports: ["3000:3000"]
    depends_on:
      db: { condition: service_healthy }
      mailpit: { condition: service_healthy }
      migrate: { condition: service_completed_successfully }
      minio-init: { condition: service_completed_successfully }

volumes:
  db-data:
  minio-data:
```

**Why.**

- **One store, one substitute.** Quads, `pgvector` embeddings, full-text search, and `pg-boss`
  job-queue tables all live in the same Postgres instance in production (Aurora Serverless v2)
  and locally (`pgvector/pgvector:pg17`, which ships the `pgvector` extension pre-built).
  Nothing needs separate parity work: one image, one healthcheck, one volume.
- **No standalone Oxigraph container.** SPARQL 1.1 support is the in-process `oxigraph` npm
  package running inside the `app` container, hydrated from Postgres via the watermarked
  projection, not a separate service to stand up, healthcheck, or keep in
  version-lockstep.
- **`migrate` as a one-shot, not app-startup logic.** Building it from the Dockerfile's
  `migrator` stage (rather than running migrations inline in `app`) keeps `pg` out of the Next
  standalone runtime's traced dependency set until app code actually imports it, and makes
  "did migrations apply" a separate, observable, retryable step gated by
  `service_completed_successfully` before `app` starts.
- **`minio-init` as a one-shot.** MinIO does not provision buckets on boot. A tiny `mc mb
--ignore-existing` one-shot against the healthy MinIO service is simpler than baking bucket
  creation into app startup, and it is the same one-shot-plus-`service_completed_successfully`
  pattern as `migrate`.
- **MinIO for S3 parity**, **Mailpit for SMTP capture**: both are drop-in local substitutes for
  managed AWS/SMTP services so the inner loop needs no real AWS credentials and never sends a
  real email.
- **Named volumes + healthchecks** mean the `app` service (and integration tests) can gate on
  `service_healthy`/`service_completed_successfully` and data persists across `up`/`down`
  without a rebuild.

**Security.**

- **No real secrets in the file.** The only credentials are the Postgres and MinIO local-dev
  passwords (`weave`/`weave`, `weave`/`weavesecret`), clearly inner-loop-only. Production
  credentials live in a managed secret store exclusively and never land here or in a
  `.env`. This file must never carry an AWS key, an API key, or a real DB DSN.
- **Least surface.** The file defines only the app plus its three inner-loop externals
  (Postgres, MinIO, Mailpit, see [[architecture]] §2) plus the two migration/bucket one-shots.
  There are no admin UIs beyond what MinIO/Mailpit ship by default, and no extra services that
  widen the local attack surface. Exactly three externals, nothing else. A fourth (a cache, a
  queue service, a search service) is out of scope by design.

**Anti-patterns.**

- Adding a standalone Oxigraph (or any separate RDF-store) container. SPARQL is in-process in
  the app. A second store would drift from the Postgres-resident quads and the watermarked
  projection.
- Adding a separate cache/broker/queue service. The job queue is `pg-boss`, backed by the
  same Postgres instance. No separate cache/broker exists in this stack, and adding one
  reintroduces the exact "another thing that behaves differently between a laptop and a cloud
  account" cost the three-externals rule exists to avoid.
- Running migrations inline at `app` startup instead of the `migrate` one-shot: this loses the
  observable, retryable, `service_completed_successfully`-gated step.
- Skipping `minio-init` and relying on the app to lazily create its own bucket: this couples
  first-request latency to bucket provisioning and can race exporter writes.
- Omitting healthchecks, then racing tests or the `app`/`migrate` services against a
  not-yet-ready Postgres/MinIO/Mailpit.
- Adding extra services (a search engine, a secrets manager emulator, etc.) into this same file
  when a task only needs the base stack. Keep it minimal and layer extras via a compose
  override.
