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

# Migration one-shot. Separate from `runner` because the Next standalone output only
# carries what the app imports — `pg` is not traced into it until the store lands (P2),
# and the migrator needs it now.
FROM base AS migrator
WORKDIR /app
RUN addgroup -S weave && adduser -S weave -G weave
COPY --from=deps --chown=weave:weave /app/node_modules ./node_modules
COPY --chown=weave:weave package.json ./
COPY --chown=weave:weave scripts/migrate.mjs ./scripts/
COPY --chown=weave:weave migrations ./migrations
# Non-root, same as `runner`. The migrator holds DATABASE_URL, so it is the last
# stage that should still be running as root.
USER weave
CMD ["node", "scripts/migrate.mjs"]

# Seed one-shot, run after `migrator`. Separate from `runner` for the same reason
# the migrator is, plus one of its own: it imports the real src/lib/db helpers as
# TypeScript (see scripts/ts-resolve.mjs), and the Next standalone output ships
# compiled JS, not the sources. So it carries src/lib/db, src/lib/auth/bootstrap.ts
# and seed/data — and only those: the seed writes rows, it does not render anything.
# bootstrap.ts is there because the seeded personas' RBAC memberships must be created
# by the same function the first-sign-up hook uses (.SPEC.md §2), not a second copy.
FROM base AS seeder
WORKDIR /app
RUN addgroup -S weave && adduser -S weave -G weave
COPY --from=deps --chown=weave:weave /app/node_modules ./node_modules
COPY --chown=weave:weave package.json ./
COPY --chown=weave:weave scripts/seed.mjs scripts/ts-resolve.mjs ./scripts/
COPY --chown=weave:weave src/lib/db ./src/lib/db
COPY --chown=weave:weave src/lib/auth/bootstrap.ts ./src/lib/auth/
COPY --chown=weave:weave seed/data ./seed/data
USER weave
CMD ["node", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--import", "./scripts/ts-resolve.mjs", "scripts/seed.mjs"]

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
