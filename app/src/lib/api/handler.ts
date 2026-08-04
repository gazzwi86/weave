import { getAuth, sessionRole } from "@/lib/auth";
import { can, routePermission } from "@/lib/auth/access";
import type { AgentPrincipal } from "@/lib/mcp/tokens";

import { FilterError } from "./filter";
import { PaginationError } from "./paginate";
import { problem } from "./problems";

/** Map thrown lib errors onto the RFC 9457 catalogue. */
export function apiError(e: unknown, instance: string): Response {
  if (e instanceof FilterError) {
    return problem("invalidFilter", { detail: e.message, instance });
  }
  if (e instanceof PaginationError) {
    return problem("invalidPagination", { detail: e.message, instance });
  }
  /*
   * The raw message never reaches the caller. A Postgres constraint violation names
   * tables and columns, a null deref names internals; RFC 9457 asks for a detail that
   * explains *this occurrence* to the client, not one that describes the server. The
   * real error goes to the server log, where the instance path ties it back.
   */
  console.error("[api] unhandled error", instance, e);
  return problem("internal", {
    detail: "The server failed to handle the request. The error has been logged.",
    instance,
  });
}

/**
 * Authentication for /api/v1/* — a valid Better Auth session, or a 401 problem document.
 *
 * `getAuth().api.getSession()` and not `getSessionCookie()` in the proxy: the proxy is
 * the optimistic cookie-presence gate Next prescribes (it accepts a forged or revoked
 * cookie), it answers with a redirect to an HTML sign-in page rather than problem+json,
 * pulling `api/` into its matcher would also gate `/api/auth/*` and break sign-in itself,
 * and route unit tests call handlers directly, where a proxy is not in the path at all.
 *
 * This is AUTHENTICATION only — is there a session. Who may do what is
 * `requirePermission` below, called from the same place for the same reason.
 */
export async function requireSession(req: Request): Promise<Response | null> {
  const instance = new URL(req.url).pathname;
  try {
    const session = (await getAuth().api.getSession({ headers: req.headers })) ?? null;
    if (session !== null) return null;
  } catch (e) {
    return apiError(e, instance);
  }
  return problem("unauthorized", {
    detail: "Sign in — this endpoint requires an active session.",
    instance,
  });
}

/**
 * Authorisation for /api/v1/* — the caller's role against the matrix in
 * src/lib/auth/access.ts, or a 403 problem document naming the permission required.
 *
 * Called from `withChaos` immediately after `requireSession`, and the argument is the
 * same one: that wrapper is the only thing every /api/v1 route passes through, so a
 * check written there cannot be left out of a new route. What makes it a check and not
 * a convention is that `routePermission` is fail-closed — a mutating method it does not
 * describe is refused — so forgetting the table is a 403 in development rather than an
 * ungated endpoint in production.
 *
 * Reads cost nothing: `routePermission` answers `null` for GET/HEAD before any session
 * or database work happens, which is correct because every role in the matrix reads
 * everything.
 *
 * 403 and not 404. Hiding a resource's existence is worth doing when the identifier is
 * the secret; here the caller is signed in, the routes are in the published contract,
 * and a 404 would tell a Contributor their merge failed for a reason they could try to
 * fix. The honest answer is the permission they are missing.
 */
export async function requirePermission(req: Request): Promise<Response | null> {
  const instance = new URL(req.url).pathname;
  const required = routePermission(req.method, instance);
  if (required === null) return null;
  try {
    if (required !== "unmapped" && can(await sessionRole(req), required)) return null;
  } catch (e) {
    return apiError(e, instance);
  }
  return problem("forbidden", {
    detail:
      required === "unmapped"
        ? `No permission is mapped for ${req.method} ${instance} in src/lib/auth/access.ts, so it is denied.`
        : `Your role does not carry the '${required}' permission required by this action.`,
    instance,
  });
}

/**
 * WHO is acting — the signed-in user's name, for the routes that must record it.
 *
 * The name and not the id because that is the ledger's own actor key:
 * `provenance.actor_id` joins `prov_agent.name`, and `proposal.author_id` is a display name too
 * (`lib/store/provenance.ts`). A name that is in no `prov_agent` row records with a
 * null agent type rather than failing, which is the existing behaviour for authors.
 *
 * THROWS when there is no session. Every /api/v1 route reaches its handler through
 * `withChaos`, which has already turned an anonymous request into a 401, so no session
 * here is an impossible state and a 500 through the wrapper's catch is the honest
 * answer — a silent "unknown" in an audit ledger is not.
 *
 * ponytail: a second `getSession()` on the routes that call it — `withChaos` already
 * fetched one and threw it away. Ceiling: one extra session lookup per merge. The
 * upgrade path is to have `requireSession` return the session and `withChaos` pass it
 * to the handler, which changes the signature of every route in the app; not worth it
 * for the one route that needs it today.
 */
/**
 * The signed-in user as a TOOL PRINCIPAL — what `runTool` needs before it will run
 * anything (src/lib/tools/registry.ts refuses a null principal outright).
 *
 * A browser request has a session, not an agent token, so `tokenId`/`label` describe
 * the session rather than a minted token. Read tools cost no permission, so the
 * snapshotted role is the caller's live `member.role`; nothing model-callable can
 * write, so there is no provenance edge to attribute here.
 *
 * `null` when there is no session or no membership. The caller passes it through
 * anyway: `runTool` turns it into a refusal the MODEL can read, which is a better
 * failure than a route that silently drops its tools.
 */
export async function sessionPrincipal(req: Request): Promise<AgentPrincipal | null> {
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) return null;
  const role = await sessionRole(req);
  if (role === null) return null;
  return { userId: session.user.id, role, tokenId: "session", label: "web session" };
}

export async function sessionActor(req: Request): Promise<string> {
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) throw new Error("sessionActor called without a session");
  return session.user.name;
}
