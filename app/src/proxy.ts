/*
 * Route protection. Next 16 renamed Middleware to Proxy — same file convention,
 * same runtime position, new name (node_modules/next/dist/docs/01-app/01-getting-
 * started/16-proxy.md). One proxy file per project, sitting next to `app/`.
 *
 * This is the OPTIMISTIC gate the Next docs prescribe: a cookie-presence check,
 * no database round trip, because a proxy runs on every request and the docs are
 * explicit that it is not a session-management or authorisation solution. The
 * AUTHORITATIVE check is `authClient.useSession()` in the workspace layout, which
 * asks the server and therefore rejects a cookie that is expired, revoked or
 * forged. Cheap gate here, real answer there.
 */
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/*
 * The (auth) route group. Route groups are erased from the URL, so this cannot be
 * derived from the directory name — it is the one place the public surface is
 * written down. Everything not listed is protected: a new workspace route is
 * covered the day it lands, which is the failure direction we want.
 */
const PUBLIC_PREFIXES = ["/sign-in", "/sign-up", "/check-email"] as const;

/** Exported for the test — the allowlist is the whole security decision. */
export const isPublicPath = (pathname: string): boolean =>
  PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

export function proxy(request: NextRequest): NextResponse {
  if (isPublicPath(request.nextUrl.pathname)) return NextResponse.next();
  if (getSessionCookie(request) !== null) return NextResponse.next();
  return NextResponse.redirect(new URL("/sign-in", request.url));
}

/*
 * ponytail: /api/** is excluded from the matcher, so /api/v1/* stays reachable
 * with no session. This is a decision, not an oversight.
 *
 * Protecting it is not a code change — it is a test change. e2e/api/contracts.spec.ts
 * (19 assertions) and the route tests under src/app/api/v1/** call these endpoints
 * with no session and would all start failing on a 401; both paths are owned by a
 * concurrent agent mid-way through replacing the data layer, so the "protect it and
 * update the tests to authenticate" half of the work cannot be done here. Shipping
 * the 401 without it is exactly the half-done state to avoid.
 *
 * public/openapi.json does not constrain the choice either way: it describes no 401
 * response, and adding one to the document is forbidden (byte-identical is a gate) —
 * an undocumented 401 is a behaviour change the tests catch and the contract does not.
 *
 * Ceiling: unauthenticated reads of the entire graph over /api/v1/*. Acceptable only
 * because §7 is one tenant per deployment behind the customer's own network boundary;
 * it is NOT acceptable on a public origin.
 * Upgrade path: a session assertion in the shared handler wrapper at
 * src/lib/api/handler.ts — one place, every route — landed together with an
 * authenticated Playwright storageState in e2e/, once that directory is free.
 */
/*
 * Everything except /api/**, Next's own assets, and anything with a file extension.
 * The extension rule covers public/ wholesale — including /openapi.json, which must
 * stay reachable for the same reason /api/v1/* does: gating the description of an
 * open API while leaving the API open is incoherent. No route in app/ has a dot in
 * its last segment, so nothing that needs protecting is caught by it.
 */
export const config = {
  matcher: ["/((?!api/|_next/|.*\\.[a-zA-Z0-9]+$).*)"],
};
