/**
 * Better Auth, for tests that run with no database.
 *
 * `vitest.config.ts` aliases `@/lib/auth` to this file (exact match — `@/lib/auth/client`
 * and `@/lib/auth/secret` still resolve normally), for the same reason `@/lib/store` is
 * aliased: the real module builds Better Auth over `getPool()`, which correctly refuses
 * to run without DATABASE_URL, and `pnpm quality` runs with it unset.
 *
 * A session exists iff the request carries a session cookie — so route tests exercise
 * both the authenticated path (the default in `src/lib/api/test-utils.ts`) and the 401.
 * Whether a cookie is *valid* is Better Auth's job and is covered by `pnpm e2e` against
 * the live stack.
 */
export const TEST_SESSION_COOKIE = "better-auth.session_token=test-session";

const SESSION = {
  session: { id: "test-session", userId: "gareth" },
  user: { id: "gareth", email: "gareth@bellbird.coffee", name: "Gareth Williams" },
};

export const getAuth = (): {
  api: { getSession: (opts: { headers: Headers }) => Promise<typeof SESSION | null> };
} => ({
  api: {
    getSession: ({ headers }) =>
      Promise.resolve(
        headers.get("cookie")?.includes("better-auth.session_token") === true
          ? SESSION
          : null,
      ),
  },
});
