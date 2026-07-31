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
import { APIError } from "better-auth/api";

export const TEST_SESSION_COOKIE = "better-auth.session_token=test-session";

/** The role a request carries when it says nothing — the least privileged one. */
export const TEST_DEFAULT_ROLE = "reader";

const SESSION = {
  session: { id: "test-session", userId: "gareth" },
  user: { id: "gareth", email: "gareth@bellbird.coffee", name: "Gareth Williams" },
};

const hasSession = (headers: Headers): boolean =>
  headers.get("cookie")?.includes("better-auth.session_token") === true;

/*
 * Stands in for `auth.api.createInvitation`/`cancelInvitation`
 * (src/app/api/v1/members/invite, .../invitations/[id]) — a tiny in-memory invitation
 * list, so a route test can assert what was sent AND drive the same `APIError`s the
 * real organization plugin throws (USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION and
 * friends), which `organizationProblem` (src/lib/api/organization-errors.ts) maps.
 * `failNextInvitation{Create,Cancel}` sets the one error the NEXT call throws, so a
 * test stays a one-liner instead of a second fake per error code.
 */
export interface FakeInvitation {
  id: string;
  email: string;
  role: string;
  organizationId: string;
  status: "pending" | "canceled";
  expiresAt: string;
  createdAt: string;
  inviterId: string;
}

let invitations: FakeInvitation[] = [];
let nextCreateError: APIError | null = null;
let nextCancelError: APIError | null = null;
let invitationSeq = 0;

/** Between tests: no invitations, no queued failure. */
export function resetInvitations(): void {
  invitations = [];
  nextCreateError = null;
  nextCancelError = null;
  invitationSeq = 0;
}

/** The next `createInvitation` call throws this instead of succeeding. */
export function failNextInvitationCreate(err: APIError): void {
  nextCreateError = err;
}

/** The next `cancelInvitation` call throws this instead of succeeding. */
export function failNextInvitationCancel(err: APIError): void {
  nextCancelError = err;
}

/** What the fixture has recorded, for a test to assert against. */
export function seededInvitations(): readonly FakeInvitation[] {
  return invitations;
}

export const getAuth = (): {
  api: {
    getSession: (opts: { headers: Headers }) => Promise<typeof SESSION | null>;
    createInvitation: (opts: {
      headers: Headers;
      body: { email: string; role: string; organizationId: string };
    }) => Promise<FakeInvitation>;
    cancelInvitation: (opts: {
      headers: Headers;
      body: { invitationId: string };
    }) => Promise<FakeInvitation>;
  };
} => ({
  api: {
    getSession: ({ headers }) => Promise.resolve(hasSession(headers) ? SESSION : null),
    createInvitation: ({ body }) => {
      if (nextCreateError) {
        const err = nextCreateError;
        nextCreateError = null;
        return Promise.reject(err);
      }
      invitationSeq += 1;
      const invitation: FakeInvitation = {
        id: `inv-${String(invitationSeq)}`,
        email: body.email,
        role: body.role,
        organizationId: body.organizationId,
        status: "pending",
        expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
        createdAt: new Date().toISOString(),
        inviterId: SESSION.user.id,
      };
      invitations.push(invitation);
      return Promise.resolve(invitation);
    },
    cancelInvitation: ({ body }) => {
      if (nextCancelError) {
        const err = nextCancelError;
        nextCancelError = null;
        return Promise.reject(err);
      }
      const invitation = invitations.find((i) => i.id === body.invitationId);
      if (!invitation) {
        return Promise.reject(
          new APIError("BAD_REQUEST", {
            message: "Invitation not found",
            code: "INVITATION_NOT_FOUND",
          }),
        );
      }
      invitation.status = "canceled";
      return Promise.resolve(invitation);
    },
  },
});

/** Stands in for the organization id read in src/lib/auth/index.ts. */
export function organizationId(): Promise<string | null> {
  return Promise.resolve("org-1");
}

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
