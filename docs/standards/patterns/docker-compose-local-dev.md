---
type: Pattern
title: "Infra — local-dev stack: Postgres + MinIO + Mailpit (compose)"
description: "Golden docker-compose.yml for the app's inner loop: the app container itself, pgvector/pgvector Postgres (quads + pgvector + FTS, Aurora substitute), MinIO (S3 substitute), and Mailpit (SMTP substitute) — each with a healthcheck and a named volume."
tags: [standards, patterns, infra, docker]
timestamp: 2026-07-01
resource: docs/standards/patterns/infra/docker-compose-local-dev.md
topic: infra
stack: docker
verification: "python3 yaml.safe_load OK (valid YAML). docker not running in this environment, so `docker compose config` was not run; yaml-parse is the achieved verification level."
---

# Infra — local-dev stack: Postgres + MinIO + Mailpit (compose)

**Intent.** Stand up the app's inner-loop dependencies with a single `docker compose up`:
**`pgvector/pgvector`** as the one datastore — quads (loaded into the in-process `oxigraph`
store at app boot), `pgvector` embeddings, full-text search, and `pg-boss` job-queue tables all
live in this one Postgres instance, the local substitute for Aurora — **MinIO** as the local
substitute for S3 (file/blob storage), and **Mailpit** as the local substitute for outbound SMTP
so emails sent by the app (e.g. Better Auth magic links) are captured, never actually delivered.
There is no standalone RDF-store container: SPARQL runs in-process via the `oxigraph` npm
package inside the app container itself, hydrated from the Postgres quads table at startup — so
the app service is listed here too, not just its dependencies. Each service has a healthcheck so
tests and dependent services wait for readiness, and a named volume so data survives restarts.

```yaml
name: app-local

services:
  app:
    build:
      context: .
      dockerfile: Dockerfile
    ports:
      - "127.0.0.1:3000:3000"
    environment:
      DATABASE_URL: postgres://app:app_local_dev@postgres:5432/app
      S3_ENDPOINT: http://minio:9000
      S3_BUCKET: app-local
      SMTP_HOST: mailpit
      SMTP_PORT: "1025"
    depends_on:
      postgres:
        condition: service_healthy
      minio:
        condition: service_healthy
      mailpit:
        condition: service_healthy
    volumes:
      - .:/app
      - /app/node_modules

  postgres:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_USER: app
      # Local-dev-only credential. NEVER used outside the inner loop — prod DB
      # credentials come exclusively from a managed secret store (see the
      # terraform/opentofu Fargate+Aurora pattern). No .env, no real secret here.
      POSTGRES_PASSWORD: app_local_dev
      POSTGRES_DB: app
    ports:
      - "127.0.0.1:5432:5432"  # loopback only — not reachable from the LAN
    volumes:
      - postgres-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d app"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 10s

  minio:
    image: minio/minio:latest # pin to a current RELEASE.* tag before real use
    command: ["server", "/data", "--console-address", ":9001"]
    environment:
      MINIO_ROOT_USER: app_local_dev
      MINIO_ROOT_PASSWORD: app_local_dev_secret  # local-dev-only, never a real credential
    ports:
      - "127.0.0.1:9000:9000"  # S3 API — loopback only
      - "127.0.0.1:9001:9001"  # console — loopback only
    volumes:
      - minio-data:/data
    healthcheck:
      test: ["CMD", "mc", "ready", "local"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 10s

  mailpit:
    image: axllent/mailpit:latest # pin to a current vX.Y.Z tag before real use
    ports:
      - "127.0.0.1:1025:1025"  # SMTP — loopback only
      - "127.0.0.1:8025:8025"  # web UI — loopback only
    volumes:
      - mailpit-data:/data
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:8025/livez"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 5s

volumes:
  postgres-data:
  minio-data:
  mailpit-data:
```

**Why.**
- **One store, one substitute.** Quads, `pgvector` embeddings, full-text search, and `pg-boss`
  job-queue tables all live in the same Postgres instance in production (Aurora) and locally
  (`pgvector/pgvector:pg16`, which ships the `pgvector` extension pre-built). There is nothing to
  keep in parity separately — one image, one healthcheck, one volume.
- **No standalone Oxigraph container.** SPARQL 1.1 support is the in-process `oxigraph` npm
  package running inside the `app` container, loaded from the Postgres quads table at boot —
  not a separate service to stand up, heal-check, or keep in version-lockstep.
- **MinIO for S3 parity**, **Mailpit for SMTP capture** — both are drop-in local substitutes for
  managed AWS/SMTP services so the inner loop needs no real AWS credentials and never sends a
  real email.
- **Pinned image tags** (`pgvector/pgvector:pg16`; pin MinIO and Mailpit to verified current tags) keep
  the stack reproducible; a floating `latest` would let a base-image bump break the inner loop
  silently.
- **Named volumes + healthchecks** mean the `app` service (and integration tests) can gate on
  `service_healthy` and data persists across `up`/`down` without a rebuild.

**Security.**
- **No real secrets in the file.** The only credentials are the Postgres and MinIO local-dev
  passwords, clearly annotated as inner-loop-only; production credentials live in a managed
  secret store exclusively and are never committed here or in a `.env`. This file must never
  carry an AWS key, an API key, or a real DB DSN.
- **Localhost-only exposure.** Every published port is bound to `127.0.0.1`, so Postgres, MinIO,
  and Mailpit are reachable only from the developer's machine, never from the LAN/untrusted
  Wi-Fi. This compose file is a dev artefact and must not run internet-facing services.
- **Least surface.** Only the app plus its three inner-loop dependencies are defined — no admin
  UIs beyond what MinIO/Mailpit ship by default, and no extra services that widen the local
  attack surface.

**Anti-patterns.**
- Floating `:latest` image tags — non-reproducible builds.
- A real secret, AWS key, or production DSN embedded here or pulled from a committed `.env`.
- Adding a standalone Oxigraph (or any separate RDF-store) container — SPARQL is in-process in
  the app; a second store would drift from the Postgres-resident quads.
- Adding a Redis service — the job queue is `pg-boss`, backed by the same Postgres instance; no
  separate cache/broker exists in this stack.
- Publishing ports as bare `"5432:5432"` (binds `0.0.0.0`) — exposes the store to the LAN; bind
  `127.0.0.1:` on every published port.
- Omitting healthchecks, then racing tests against a not-yet-ready Postgres/MinIO/Mailpit.
- Adding LocalStack/Ollama/other extras into this same file when a task only needs the base four
  services — keep the base stack minimal and layer extras via a compose override.
