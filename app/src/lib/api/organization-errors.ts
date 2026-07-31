/**
 * Maps the organization plugin's own thrown `APIError`s (Better Auth's
 * `crud-invites.mjs` — `createInvitation`/`cancelInvitation`) onto the RFC 9457
 * catalogue, the same way `apiError` (./handler.ts) does for this app's own thrown
 * errors. A separate function and not a case in `apiError` because `APIError.body.code`
 * is a Better-Auth vocabulary (`USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION`, …), not
 * this app's, and only the two invite routes ever see one.
 */
import { APIError } from "better-auth/api";

import { problem } from "./problems";

/** `e.body.code`, when `e` actually carries one — `APIError.from` always sets it. */
function codeOf(e: APIError): string {
  return typeof e.body?.code === "string" ? e.body.code : "";
}

export function organizationProblem(e: unknown, instance: string): Response {
  if (!(e instanceof APIError)) {
    console.error("[api] unhandled organization error", instance, e);
    return problem("internal", {
      detail: "The server failed to handle the request. The error has been logged.",
      instance,
    });
  }
  const code = codeOf(e);
  const detail = e.body?.message ?? e.message;

  // Already a member, already invited, or resending a spent invitation — the request
  // is well-formed and the caller is allowed to make it, but it conflicts with the
  // invitation's or the organization's current state.
  if (
    code === "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION" ||
    code === "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION" ||
    code === "INVITATION_LIMIT_REACHED" ||
    code === "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED"
  ) {
    return problem("conflict", { detail, instance });
  }
  if (code === "INVITATION_NOT_FOUND") {
    return problem("notFound", { detail, instance });
  }
  // The plugin's OWN rank ceiling on invites (`creatorRole`) — a second, independent
  // check from this app's `invitation:create` gate in ./access.ts. Both must refuse the
  // same request for "nobody may invite above their own rank" to hold.
  if (code.startsWith("YOU_ARE_NOT_ALLOWED")) {
    return problem("forbidden", { detail, instance });
  }
  if (e.status === "BAD_REQUEST") {
    return problem("validationFailed", { detail, instance });
  }
  console.error("[api] unhandled organization error", instance, e);
  return problem("internal", {
    detail: "The server failed to handle the request. The error has been logged.",
    instance,
  });
}
