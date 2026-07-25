import { request, type APIRequestContext } from "@playwright/test";

import { BASE_URL } from "./env";
import { ACCOUNTS, PERSONA_PASSWORD } from "./personas";

interface HealthBody {
  status?: string;
  chaos?: { mode?: string };
}

/**
 * POST to Better Auth, waiting out its rate limiter.
 *
 * /sign-in* and /sign-up* are capped at 3 requests per 10s per IP by Better
 * Auth's own default rules, and four personas need more than three — so a 429 is
 * an expected part of setup, not a failure. The wait comes from the server's own
 * `X-Retry-After` rather than a guessed sleep.
 *
 * Every call carries an explicit `origin`, matching what a browser would send.
 * Better Auth refuses a cross-origin write with INVALID_ORIGIN unless the origin
 * is BETTER_AUTH_URL or in BETTER_AUTH_TRUSTED_ORIGINS, and the compose stack
 * publishes the app on a different port than BETTER_AUTH_URL names. Sending the
 * header here means that misconfiguration fails once, in setup, with a sentence —
 * instead of as seven identical browser timeouts.
 */
async function post(api: APIRequestContext, path: string, data: Record<string, string>) {
  for (let attempt = 0; ; attempt++) {
    const res = await api.post(path, { data, headers: { origin: BASE_URL } });
    const body = await res.text();
    if (body.includes("INVALID_ORIGIN")) {
      throw new Error(
        `Better Auth rejected the origin ${BASE_URL}. It only trusts BETTER_AUTH_URL ` +
          `plus BETTER_AUTH_TRUSTED_ORIGINS, and the app container publishes on a ` +
          `different port than BETTER_AUTH_URL names. Set ` +
          `BETTER_AUTH_TRUSTED_ORIGINS=${BASE_URL} on the \`app\` service and recreate it.`,
      );
    }
    if (res.status() !== 429 || attempt === 4) return { ok: res.ok(), body };
    const retryAfter = Number(res.headers()["x-retry-after"] ?? 10);
    await new Promise((resolve) => setTimeout(resolve, (retryAfter + 1) * 1000));
  }
}

/**
 * The persona's session cookies, creating the account if it is not there yet.
 *
 * Sign-in FIRST, sign-up only on failure: a sign-up costs the same rate-limit
 * budget whether or not it succeeds, and the steady state after the first run is
 * that all four accounts exist. Sign-up also returns a session of its own, so the
 * create path needs no second round trip.
 *
 * That makes a fresh `pnpm migrate --reset && pnpm seed` immediately testable:
 * the first `pnpm e2e` after it creates the four accounts, every run after that
 * finds them, and neither run needs a hand-tended database.
 */
async function sessionFor(api: APIRequestContext, email: string, name: string) {
  const signIn = await post(api, "/api/auth/sign-in/email", {
    email,
    password: PERSONA_PASSWORD,
  });
  if (!signIn.ok) {
    const signUp = await post(api, "/api/auth/sign-up/email", {
      email,
      name,
      password: PERSONA_PASSWORD,
    });
    if (signUp.body.includes("USER_ALREADY_EXISTS")) {
      throw new Error(
        `Persona ${email} exists but its password is not the fixture one. An account ` +
          `created by hand shadows the fixture — delete it, or start from a clean ` +
          `\`pnpm migrate --reset && pnpm seed\`.`,
      );
    }
    if (!signUp.ok) {
      throw new Error(`Could not create the persona account ${email}: ${signUp.body}`);
    }
  }
  return (await api.storageState()).cookies;
}

/**
 * Global setup — three gates, each failing with a sentence rather than a wall of
 * Playwright timeouts:
 *
 * 1. the stack is up (otherwise every spec times out identically and says nothing);
 * 2. chaos injection is OFF — .SPEC.md §8 is explicit that it must not be enabled
 *    during functional/integration runs, and a 1% injected 504 is indistinguishable
 *    from a real regression at 3am;
 * 3. every §3 persona has an account and a live session (see e2e/personas.ts for
 *    why the accounts are made here and not in the seed).
 *
 * The sessions ride to the workers in E2E_SESSIONS: workers are forked after this
 * returns and inherit the environment, so no file is written — which also keeps
 * `pnpm e2e:visual`, running as root in a container over a bind mount, from
 * leaving root-owned state in the working tree.
 */
export default async function preflight(): Promise<void> {
  const url = `${BASE_URL}/api/v1/health`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch (cause) {
    throw new Error(
      `Weave stack unreachable at ${BASE_URL}. Start it with \`docker compose up -d\` ` +
        `from the repo root, or point E2E_BASE_URL somewhere else.`,
      { cause },
    );
  }
  if (!res.ok) {
    throw new Error(`${url} returned ${String(res.status)} — the stack is not healthy.`);
  }
  const body = (await res.json()) as HealthBody;
  const mode = body.chaos?.mode ?? "unknown";
  if (mode !== "off") {
    throw new Error(
      `Chaos injection is '${mode}'. .SPEC.md §8 forbids chaos during functional runs — ` +
        `restart the app with CHAOS=off before running the suite.`,
    );
  }

  const sessions: Record<string, unknown> = {};
  for (const { email, name } of Object.values(ACCOUNTS)) {
    // One request context per persona: they share a cookie name, so a single
    // jar would leave every persona holding the last one's session.
    const api = await request.newContext({ baseURL: BASE_URL });
    sessions[email] = await sessionFor(api, email, name);
    await api.dispose();
  }
  process.env.E2E_SESSIONS = JSON.stringify(sessions);
}
