# One cloud-agnostic container (.SPEC.md §8): Next.js UI + BFF + MCP endpoint +
# in-process pg-boss worker. Same image runs local compose and, later, Fargate ARM.
FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# Runtime-only tree for the two one-shot stages. `migrator` and `seeder` used to copy
# `deps`' node_modules verbatim — the full dev tree (storybook, playwright, vitest,
# three) — which made each image 1.17GB to run a script that needs `pg`, `oxigraph`,
# `zod` and `better-auth/crypto`. Same lockfile, same resolution, `--prod` drops
# devDependencies only.
#
# `--no-optional` on top of it, measured: the optional entries are all build-time
# native binaries for the *app* — @next/swc-linux-arm64-musl (119M),
# sharp-libvips (16M), @rolldown/binding (17M), esbuild, lightningcss. Neither of
# these stages ever runs `next`, so they are 170M of dead weight here. node_modules
# 563M -> 315M.
#
# ponytail: one extra flag, no second manifest. Ceiling: `next` itself is still
# 168M of this tree because it is a real `dependencies` entry and `--prod` keeps
# it, even though neither script imports it. Cutting that needs a script-only
# package manifest (or a pnpm workspace + `pnpm deploy --filter`), which is a
# second dependency list to keep in sync — not worth it for ~170M until these
# images are actually pushed somewhere.
FROM base AS prod-deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod --no-optional

# Migration one-shot. Separate from `runner` because the Next standalone output only
# carries what the app imports — `pg` is not traced into it until the store lands (P2),
# and the migrator needs it now.
FROM base AS migrator
WORKDIR /app
RUN addgroup -S weave && adduser -S weave -G weave
COPY --from=prod-deps --chown=weave:weave /app/node_modules ./node_modules
COPY --chown=weave:weave package.json ./
COPY --chown=weave:weave scripts/migrate.mjs ./scripts/
COPY --chown=weave:weave migrations ./migrations
# Non-root, same as `runner`. The migrator holds DATABASE_URL, so it is the last
# stage that should still be running as root.
USER weave
CMD ["node", "scripts/migrate.mjs"]

# Seed one-shot, run after `migrator`. Separate from `runner` for the same reason
# the migrator is, plus one of its own: it imports the real src/lib/db helpers as
# TypeScript (Node 24 strips the types itself), and the Next standalone output ships
# compiled JS, not the sources. So it carries src/lib/db, src/lib/auth/bootstrap.ts
# and seed/data — and only those: the seed writes rows, it does not render anything.
# bootstrap.ts is there because the seeded personas' RBAC memberships must be created
# by the same function the first-sign-up hook uses (.SPEC.md §2), not a second copy.
FROM base AS seeder
WORKDIR /app
RUN addgroup -S weave && adduser -S weave -G weave
COPY --from=prod-deps --chown=weave:weave /app/node_modules ./node_modules
COPY --chown=weave:weave package.json ./
COPY --chown=weave:weave scripts/seed.mjs scripts/graph-triples.mjs ./scripts/
COPY --chown=weave:weave src/lib/db ./src/lib/db
COPY --chown=weave:weave src/lib/auth/bootstrap.ts ./src/lib/auth/
# seed.mjs renders the seeded shapes to SHACL RDF through the same render.ts the
# backfill uses, so seed and backfill cannot disagree. That pulls in skolem.ts.
COPY --chown=weave:weave src/lib/shacl/render.ts src/lib/shacl/constraints.ts ./src/lib/shacl/
COPY --chown=weave:weave src/lib/rdf/skolem.ts ./src/lib/rdf/
# The seeder gates every derivation body through the same assertMonotonic the
# loader runs, so a non-monotone rule cannot enter the policy graph by the back
# door. A file seed.mjs imports must be copied here or the container dies at
# import, which no agent sees: they all run the seeder from the host.
COPY --chown=weave:weave src/lib/reason/monotonic.ts src/lib/reason/rules.ts ./src/lib/reason/
COPY --chown=weave:weave src/lib/sparql/store.ts ./src/lib/sparql/
COPY --chown=weave:weave src/lib/store/triples.ts ./src/lib/store/
COPY --chown=weave:weave src/lib/iri.ts ./src/lib/
COPY --chown=weave:weave seed/data ./seed/data
USER weave
CMD ["node", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/seed.mjs"]

FROM deps AS builder
WORKDIR /app
COPY . .
RUN pnpm build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S weave && adduser -S weave -G weave
COPY --from=builder --chown=weave:weave /app/public ./public
COPY --from=builder --chown=weave:weave /app/.next/standalone ./
COPY --from=builder --chown=weave:weave /app/.next/static ./.next/static
USER weave
EXPOSE 3000
ENV HOSTNAME=0.0.0.0
CMD ["node", "server.js"]
