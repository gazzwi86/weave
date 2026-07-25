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
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY scripts/migrate.mjs ./scripts/
COPY migrations ./migrations
CMD ["node", "scripts/migrate.mjs"]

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
