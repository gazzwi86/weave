import type { Problem } from "../schemas/common";

/**
 * RFC 9457 error catalogue. Problem type URIs are stable identifiers —
 * they don't need to resolve, but each is documented in .SPEC.md.
 */
const BASE = "https://weave.dev/problems";

export const PROBLEM_TYPES = {
  validationFailed: {
    type: `${BASE}/validation-failed`,
    title: "Validation failed",
    status: 400,
  },
  invalidFilter: {
    type: `${BASE}/invalid-filter`,
    title: "Invalid filter expression",
    status: 400,
  },
  invalidPagination: {
    type: `${BASE}/invalid-pagination`,
    title: "Invalid pagination parameters",
    status: 400,
  },
  unauthorized: {
    type: `${BASE}/unauthorized`,
    title: "Authentication required",
    status: 401,
  },
  notFound: {
    type: `${BASE}/not-found`,
    title: "Resource not found",
    status: 404,
  },
  conflict: {
    type: `${BASE}/conflict`,
    title: "Request conflicts with resource state",
    status: 409,
  },
  internal: {
    type: `${BASE}/internal`,
    title: "Internal server error",
    status: 500,
  },
  gatewayTimeout: {
    type: `${BASE}/gateway-timeout`,
    title: "Upstream timed out",
    status: 504,
  },
} as const satisfies Record<string, Pick<Problem, "type" | "title" | "status">>;

export type ProblemTypeKey = keyof typeof PROBLEM_TYPES;

interface ProblemExtras {
  detail?: string;
  instance?: string;
  errors?: { path: string; message: string }[];
  chaos?: boolean;
  headers?: Record<string, string>;
}

/** Build an `application/problem+json` Response from a catalogue entry. */
export function problem(key: ProblemTypeKey, extras: ProblemExtras = {}): Response {
  const { headers, ...members } = extras;
  const body: Problem = { ...PROBLEM_TYPES[key], ...members };
  return Response.json(body, {
    status: body.status,
    headers: { "content-type": "application/problem+json", ...headers },
  });
}

/** Zod issues → problem+json field errors. */
export function zodIssuesToErrors(
  issues: { path: PropertyKey[]; message: string }[],
): { path: string; message: string }[] {
  return issues.map((i) => ({
    path: i.path.map(String).join(".") || "(root)",
    message: i.message,
  }));
}
