-- Better Auth schema — .SPEC.md §7 "Auth". Generated, not hand-written.
--
-- Command, exactly as run (from app/, against a database with 0001 applied and NO
-- auth tables — the CLI emits only the delta against the live database):
--   DATABASE_URL=postgres://... BETTER_AUTH_SECRET=... \
--     pnpm dlx @better-auth/cli@1.4.21 generate \
--     --config src/lib/auth/index.ts --output /tmp/0002_auth.gen.sql -y
-- This comment header was then prepended by hand; regenerating overwrites whatever
-- path you point --output at, so generate to a temp file and re-prepend.
--
--   better-auth        1.6.25   (the config in src/lib/auth/ — owns these tables)
--   @better-auth/cli   1.4.21   (latest published; 1.6.x ships no CLI release)
--
-- The CLI/library version skew is checked, not assumed: better-auth 1.6.25's own
-- getMigrations(auth.options) introspects the migrated database and reports
-- toBeCreated: [] / toBeAdded: [], i.e. what is applied below is exactly the schema
-- 1.6.25 expects. Re-run that check after any better-auth upgrade.
--
-- The DDL below is upstream's output, VERBATIM — quoted camelCase and lowercase
-- keywords included. It does not match 0003_baseline.sql's snake_case house style and
-- must not be reformatted: Better Auth's own migrator introspects these exact
-- column names, and editing them forks us from upstream on every version bump.
-- 0003_baseline.sql states the same rule. Regenerate rather than patch; the CLI emits
-- only the delta against the live database, so re-running it here yields nothing.
--
-- Tables: user, session, account, verification (core) + organization, member,
-- invitation (organization plugin = workspaces, teams within the one company that
-- owns this deployment — §7 "Tenancy" is one tenant per deployment, so there is
-- deliberately no tenant column anywhere below).

create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);

create table "session" ("id" text not null primary key, "expiresAt" timestamptz not null, "token" text not null unique, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade, "activeOrganizationId" text);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);

create table "organization" ("id" text not null primary key, "name" text not null, "slug" text not null unique, "logo" text, "createdAt" timestamptz not null, "metadata" text);

create table "member" ("id" text not null primary key, "organizationId" text not null references "organization" ("id") on delete cascade, "userId" text not null references "user" ("id") on delete cascade, "role" text not null, "createdAt" timestamptz not null);

create table "invitation" ("id" text not null primary key, "organizationId" text not null references "organization" ("id") on delete cascade, "email" text not null, "role" text, "status" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "inviterId" text not null references "user" ("id") on delete cascade);

create index "session_userId_idx" on "session" ("userId");

create index "account_userId_idx" on "account" ("userId");

create index "verification_identifier_idx" on "verification" ("identifier");

create unique index "organization_slug_uidx" on "organization" ("slug");

create index "member_organizationId_idx" on "member" ("organizationId");

create index "member_userId_idx" on "member" ("userId");

create index "invitation_organizationId_idx" on "invitation" ("organizationId");

create index "invitation_email_idx" on "invitation" ("email");