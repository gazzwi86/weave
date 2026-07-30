/**
 * Better Auth, for tests that run with no database.
 *
 * `vitest.config.ts` aliases `@/lib/auth` to this file (exact match — `@/lib/auth/client`
 * and `@/lib/auth/secret` still resolve normally), for the same reason `@/lib/store` is
 * aliased: the real module builds Better Auth over `getPool()`, which correctly refuses
 * to run without DATABASE_URL, and `pnpm gate` runs with it unset.
 *
 * A session exists iff the request carries a session cookie — so route tests exercise
 * both the authenticated path (the default in `src/lib/api/test-utils.ts`) and the 401.
 * Whether a cookie is *valid* is Better Auth's job and is covered by `pnpm e2e` against
 * the live stack.
 *
 * THE ROLE comes off a second cookie, `weave-test-role`, and defaults to the LEAST
 * privileged role, `"reader"`. Deliberate, and the reverse of what this fixture used to
 * do: with an Owner default, every test asserting a 200 for a permitted action passed
 * whether or not the matrix granted it — open the matrix wide and only the 403
 * assertions would have noticed. A success case now has to name the role it needs
 * (`asRole("contributor")`, src/lib/api/test-utils.ts), so the 200 is evidence.
 * Only the `member.role` LOOKUP is faked here: the matrix itself (`@/lib/auth/access`,
 * which is NOT aliased) is the shipped one, so a route test asserting either a 200 or a
 * 403 is asserting against the real table.
 */
export const TEST_SESSION_COOKIE = "better-auth.session_token=test-session";

/** The role a request carries when it says nothing — the least privileged one. */
export const TEST_DEFAULT_ROLE = "reader";

const SESSION = {
  session: { id: "test-session", userId: "gareth" },
  user: { id: "gareth", email: "gareth@bellbird.coffee", name: "Gareth Williams" },
};

const hasSession = (headers: Headers): boolean =>
  headers.get("cookie")?.includes("better-auth.session_token") === true;

export const getAuth = (): {
  api: { getSession: (opts: { headers: Headers }) => Promise<typeof SESSION | null> };
} => ({
  api: {
    getSession: ({ headers }) => Promise.resolve(hasSession(headers) ? SESSION : null),
  },
});

/** Stands in for the session email read in src/lib/auth/index.ts. */
export function sessionEmail(req: Request): Promise<string | null> {
  return Promise.resolve(hasSession(req.headers) ? SESSION.user.email : null);
}

/** Stands in for the `member.role` read in src/lib/auth/index.ts. */
export function sessionRole(req: Request): Promise<string | null> {
  if (!hasSession(req.headers)) return Promise.resolve(null);
  const role = /weave-test-role=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
  return Promise.resolve(role ?? TEST_DEFAULT_ROLE);
}

/**
 * Stands in for the `member.id` read in src/lib/auth/index.ts. Defaults to
 * `SESSION.user.id` ("gareth", matching store-fixture.ts's `seed/data/members.json`
 * row), overridable with the `weave-test-member` cookie (`asMember`,
 * src/lib/api/test-utils.ts) for tests asserting a per-member boundary.
 */
export function sessionMemberId(req: Request): Promise<string | null> {
  if (!hasSession(req.headers)) return Promise.resolve(null);
  const id = /weave-test-member=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
  return Promise.resolve(id ?? SESSION.user.id);
}
