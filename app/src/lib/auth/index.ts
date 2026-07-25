/*
 * Better Auth server config (.SPEC.md §7 "Auth" / "Tenancy", §10 MVP 4).
 *
 * Postgres is the single system of record, so Better Auth runs on its built-in
 * Kysely adapter straight over the `pg` Pool — no ORM in between. Better Auth owns
 * its own tables; the DDL lives in migrations/0002_auth.sql and is CLI-generated,
 * never hand-written (same rule 0001_init.sql states for pg-boss).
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
 * ponytail: authorisation is exactly what the organization plugin ships —
 * owner / admin / member, per organization. A bespoke RBAC matrix is an explicit
 * §2 non-goal. Ceiling: any permission that is not "who may administer this
 * workspace" has nowhere to live. Upgrade path: the plugin's own access-control
 * (`ac` + `dynamicAccessControl`) before anything bespoke.
 *
 * ponytail: no tenant column, anywhere. §7 "Tenancy" is one tenant per deployment
 * (BYO-cloud, one company per install), so organizations are teams *within* the
 * single company and are not a trust boundary. Ceiling: this config is unsafe for
 * a shared hosted database. Upgrade path: fail-closed per-tenant graph isolation,
 * which §7 already scopes to hosted multi-tenant and out of the MVP.
 */
import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins";

import { getPool } from "@/lib/db/pool";
import { type SendMailInput, sendMail } from "@/lib/mail";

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

    // No `sendInvitationEmail` yet — there is no accept-invitation route to link to.
    plugins: [organization()],
  });

let cached: ReturnType<typeof buildAuth> | undefined;

export function getAuth(): ReturnType<typeof buildAuth> {
  cached ??= buildAuth();
  return cached;
}
