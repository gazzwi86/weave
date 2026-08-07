/*
 * Better Auth server config (.SPEC.md §7 "Auth" / "Tenancy", §10 MVP 4).
 *
 * Postgres is the single system of record, so Better Auth runs on its built-in
 * Kysely adapter straight over the `pg` Pool — no ORM in between. Better Auth owns
 * its own tables; the DDL lives in migrations/0002_auth.sql and is CLI-generated,
 * never hand-written (same rule 0003_baseline.sql states for pg-boss).
 *
 * Mounted at /api/auth/[...all]. Deliberately NOT under /api/v1 — that prefix is
 * the frozen BFF contract in public/openapi.json and Better Auth's routes are not
 * part of it.
 *
 * Two settings are NOT optional, unlike the OAuth and SMTP config below.
 * BETTER_AUTH_SECRET signs sessions: unset under NODE_ENV=production, betterAuth()
 * still constructs, boot still succeeds, and the FIRST request throws — a 500 with
 * no startup signal. BETTER_AUTH_URL only warns when unset, and callbacks then
 * derive the origin from the request, which is wrong behind a proxy.
 *
 * Authorisation is the four-role matrix in ./access.ts (.SPEC.md §2 "RBAC",
 * decided 2026-07-28), handed to the organization plugin as `{ ac, roles }` — the
 * upgrade path the previous note here pointed at, taken. The plugin's own defaults
 * (owner/admin/member) are replaced, not extended: `admin` and `member` no longer
 * exist, and `creatorRole` stays its default `owner`, which is one of ours.
 *
 * ponytail: no tenant column, anywhere. §7 "Tenancy" is one tenant per deployment
 * (BYO-cloud, one company per install), so organizations are teams *within* the
 * single company and are not a trust boundary. Ceiling: this config is unsafe for
 * a shared hosted database. Upgrade path: fail-closed per-tenant graph isolation,
 * which §7 already scopes to hosted multi-tenant and out of the MVP.
 */
import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins";

import { getPool, withTransaction } from "@/lib/db/pool";
import { type SendMailInput, sendMail } from "@/lib/mail";

import { ac, roles } from "./access";
import { ensureMembership, organizationId as resolveOrganizationId } from "./bootstrap";
import { socialProvidersFromEnv } from "./providers";

/*
 * Fire-and-forget delivery. Better Auth's own docs say not to await the send —
 * a sign-up whose response time varies with SMTP latency leaks whether an address
 * exists. A failed send (including SMTP_URL unset, which rejects with
 * MailNotConfiguredError) is logged, never thrown: it must not take the request
 * with it, and an unhandled rejection would take the process with it.
 *
 * ponytail: log-and-drop, no retry and no outbox. Ceiling: a transient SMTP blip
 * silently loses one verification mail and the user has to ask for another.
 * Upgrade path: enqueue on the pg-boss queue §7 already puts in-process.
 */
const deliver = (input: Omit<SendMailInput, "from">): Promise<void> => {
  void sendMail({ from: process.env.MAIL_FROM ?? "weave@localhost", ...input }).catch(
    (err: unknown) => {
      console.error("[auth] email delivery failed", err);
    },
  );
  // Already-resolved: Better Auth awaits these hooks, so returning the send would
  // reintroduce the SMTP latency this function exists to keep off the request.
  return Promise.resolve();
};

// Built on first request, never at import. `next build` evaluates every route
// module to collect page data, and constructing Better Auth here would call
// getPool() — which correctly refuses to run without DATABASE_URL, breaking a
// build that has no business needing a database.
// buildAuth is a separate function so ReturnType keeps the options generic that
// betterAuth() infers — annotating getAuth as ReturnType<typeof betterAuth> erases
// it to BetterAuthOptions and stops type-checking.
const buildAuth = () =>
  betterAuth({
    // The one process-wide pool — Better Auth's Kysely adapter shares it with every
    // other query in the app rather than opening a second pool against DATABASE_URL.
    database: getPool(),

    // Always available, including on an install with no OAuth credentials at all.
    emailAndPassword: {
      enabled: true,
      sendResetPassword: ({ user, url }) =>
        deliver({
          to: user.email,
          subject: "Reset your Weave password",
          text: `Reset your password: ${url}`,
        }),
    },

    // `requireEmailVerification` is deliberately left off: an install with no
    // SMTP_URL still needs to be able to sign its first operator in.
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: ({ user, url }) =>
        deliver({
          to: user.email,
          subject: "Verify your Weave email address",
          text: `Verify your email address: ${url}`,
        }),
    },

    socialProviders: socialProvidersFromEnv(process.env),

    /*
     * THE BOOTSTRAP (.SPEC.md §2 "RBAC"): the first sign-up becomes Owner, alone.
     * It granted Owner and Steward together until ccf2fe1; the rank makes a paired
     * grant meaningless, and the role vocabulary could not round-trip the pair.
     *
     * `user.create.after` and not the sign-in path: it fires once per account, for
     * email/password and every social provider alike, and it is the only moment at
     * which "is this deployment still ownerless" has a stable answer. A throw here
     * fails the sign-up, which is the direction to fail — an account that exists with
     * no membership can read but never write, and would need a hand-written row.
     */
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await withTransaction((tx) => ensureMembership(tx, user.id));
          },
        },
      },
    },

    // `ac` + `roles` replace owner/admin/member with the four in ./access.ts, so the
    // plugin's own member endpoints and this app's routes read one matrix.
    plugins: [
      organization({
        ac,
        roles,
        // Mirrors sendResetPassword/sendVerificationEmail above — fire-and-forget,
        // logged and dropped on failure. Links to /accept-invite, which calls
        // `authClient.organization.acceptInvitation` once the invited person has a
        // session (sign-in/up both honour `?next=` back to this same link).
        sendInvitationEmail: ({ email, invitation, organization: org, inviter }) => {
          const origin = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
          const url = `${origin}/accept-invite?id=${invitation.id}`;
          return deliver({
            to: email,
            subject: `${inviter.user.name} invited you to ${org.name} on Weave`,
            text:
              `${inviter.user.name} invited you to join ${org.name} on Weave, as a ` +
              `${invitation.role}. Accept the invite: ${url}\n\n` +
              "The link expires in 48 hours and works once.",
          });
        },
        organizationHooks: {
          /*
           * RECONCILES THE DUPLICATE-MEMBER-ROW DEFECT. `acceptInvitation` (the
           * plugin's own route) unconditionally inserts a new `member` row for the
           * invited role — but an invited person who has never signed in before gets
           * ANOTHER `member` row first, from `databaseHooks.user.create.after` below,
           * at the bootstrap DEFAULT_ROLE (`reader`). Every role read in this file
           * picks the OLDEST row (`ORDER BY "createdAt", id LIMIT 1`), so without this
           * hook the bootstrap Reader row always wins and the invited role would
           * silently never take effect.
           *
           * Deletes every OTHER membership the same user holds in this organization,
           * keeping only the row `acceptInvitation` just created — the one carrying
           * `invitation.role`, the role actually offered and accepted. Runs after the
           * plugin's own insert has committed, so there is a brief window (this one
           * follow-up query) where both rows exist; nothing reads `member` in that
           * window except this hook.
           */
          afterAcceptInvitation: async ({ member, user, organization: org }) => {
            await getPool().query(
              `DELETE FROM member WHERE "userId" = $1 AND "organizationId" = $2 AND id <> $3`,
              [user.id, org.id, member.id],
            );
          },
        },
      }),
    ],
  });

let cached: ReturnType<typeof buildAuth> | undefined;

export function getAuth(): ReturnType<typeof buildAuth> {
  cached ??= buildAuth();
  return cached;
}

/**
 * The role the request's caller holds — the raw `member.role` value, which may be the
 * comma-separated `"owner,steward"`. `null` when there is no session, or when the user
 * has no membership at all (an account created before the 0003 baselineed, or
 * one whose bootstrap hook failed); both are denied by `can()`, which is the safe
 * direction.
 *
 * A direct read of Better Auth's own `member` table rather than
 * `auth.api.hasPermission`: that endpoint resolves the member through
 * `session.activeOrganizationId`, which is null until something sets it, so using it
 * would mean adding a session hook and having every permission check depend on it. With
 * one organization per deployment (§7 "Tenancy") there is nothing to disambiguate — the
 * user has one membership — and the matching is `can()`'s, which splits the column
 * exactly the way the plugin's own `hasPermissionFn` does.
 *
 * ponytail: same repeated `getSession()` as `sessionActor` and `sessionEmail` —
 * `withChaos` already fetched one and threw it away. Ceiling: PATCH /members/\{id\} now
 * costs three session lookups (requireSession, sessionRole, sessionEmail) plus one
 * member lookup; a GET pays one, and an unauthenticated read pays nothing because
 * `routePermission` returns null before any of this. Upgrade path is the one
 * `sessionActor` names — thread the session through the wrapper, which changes the
 * signature of every route in the app.
 */
/**
 * The caller's email address, or `null` when there is no session — the key the members
 * slice joins a `principal` row to a Better Auth account on (the 0003 baseline). It is
 * what turns `you: true` from "who this deployment demos as" into "the caller", and so
 * what lets the browser read the caller's OWN role off GET /api/v1/members.
 */
export async function sessionEmail(req: Request): Promise<string | null> {
  const session = await getAuth().api.getSession({ headers: req.headers });
  return session?.user.email ?? null;
}

export async function sessionRole(req: Request): Promise<string | null> {
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) return null;
  const { rows } = await getPool().query<{ role: string }>(
    `SELECT role FROM member WHERE "userId" = $1 ORDER BY "createdAt", id LIMIT 1`,
    [session.user.id],
  );
  return rows[0]?.role ?? null;
}

/**
 * The caller's `member.id` — the ORGANIZATION MEMBERSHIP row, not `user.id` — for
 * per-member state that must not leak across accounts (notification read-state:
 * .TASKS.md "Demo-local UI: wire to the BFF"). Same one-organization-per-deployment
 * shortcut as `sessionRole` above: no `activeOrganizationId` needed because there is
 * only one membership to find.
 */
export async function sessionMemberId(req: Request): Promise<string | null> {
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) return null;
  const { rows } = await getPool().query<{ id: string }>(
    `SELECT id FROM member WHERE "userId" = $1 ORDER BY "createdAt", id LIMIT 1`,
    [session.user.id],
  );
  return rows[0]?.id ?? null;
}

/**
 * The deployment's organization id, for the routes that call `auth.api.createInvitation`
 * / `cancelInvitation` directly and so cannot rely on `session.activeOrganizationId`
 * (§7 "Tenancy" — that field is never set; see `sessionRole` above). `null` only on a
 * database with no organization row yet, which no Owner-gated route can ever observe.
 */
export async function organizationId(): Promise<string | null> {
  return resolveOrganizationId(getPool());
}
