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
 * /api/** stays out of the matcher, but /api/v1/* is NOT unauthenticated: the session
 * check for it lives in withChaos (src/lib/chaos/index.ts), the wrapper every /api/v1
 * route goes through, via requireSession() in src/lib/api/handler.ts.
 *
 * It belongs there and not here. This proxy is the optimistic cookie-presence gate the
 * Next docs prescribe — it would accept a forged or revoked cookie — and it answers
 * with a redirect to an HTML page, where an API caller is owed an RFC 9457 document.
 * Matching api/ here would also gate /api/auth/*, i.e. sign-in itself. The handler-side
 * check is authoritative, returns problem+json, and is in the path of the route unit
 * tests, which call handlers directly and never see a proxy.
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
