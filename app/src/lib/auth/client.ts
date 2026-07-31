/*
 * Better Auth in the browser — the client half of @/lib/auth.
 *
 * No `baseURL`: the client and the auth API are the same origin, mounted at
 * /api/auth/*, so the default relative base is already right. Passing one would
 * add a second place that has to agree with BETTER_AUTH_URL, and disagreeing
 * fails as a CSRF rejection rather than anything that reads like a config bug.
 *
 * `better-auth/react` (not `better-auth/client`) because `useSession` is the
 * authoritative session read in the workspace chrome: it calls the server, so a
 * cookie that is present but expired, revoked or forged still resolves to null.
 */
import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";

/*
 * `organizationClient()` — no options: the server side ({ ac, roles } in ./index.ts)
 * is what actually enforces anything, this only gives the browser
 * `authClient.organization.acceptInvitation`, the one org-plugin client call the app
 * makes (src/app/(auth)/accept-invite/page.tsx).
 */
export const authClient = createAuthClient({ plugins: [organizationClient()] });

/**
 * Message to show a human for a failed client call.
 *
 * Better Auth returns `{ data, error }` rather than throwing, and `error.message`
 * is already a readable sentence for the cases users actually hit ("Invalid email
 * or password", "User already exists"). `fallback` covers a transport failure,
 * where there is a status but no body to take a message from.
 */
export const authErrorMessage = (
  error: Readonly<{ message?: string; statusText?: string }> | null,
  fallback: string,
): string => error?.message ?? error?.statusText ?? fallback;
