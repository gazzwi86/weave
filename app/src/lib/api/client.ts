import type { Problem } from "../schemas/common";

/** Typed error carrying the parsed RFC 9457 problem document. */
export class ApiError extends Error {
  readonly problem: Problem;
  readonly status: number;

  constructor(problem: Problem) {
    super(problem.detail ?? problem.title);
    this.name = "ApiError";
    this.problem = problem;
    this.status = problem.status;
  }

  /** True when the failure was injected by the chaos middleware. */
  get isChaos(): boolean {
    return this.problem.chaos === true;
  }
}

/** Non-problem failures (network down, JSON parse) still render as RFC 9457. */
export function toProblem(error: unknown): Problem {
  if (error instanceof ApiError) return error.problem;
  return {
    type: "about:blank",
    title: "Request failed",
    status: 0,
    detail: error instanceof Error ? error.message : String(error),
  };
}

export type LinkRel = "first" | "prev" | "next" | "last";

const LINK_RELS: readonly LinkRel[] = ["first", "prev", "next", "last"];

/** Parse an RFC 5988 Link header into rel → URL. */
export function parseLinkHeader(header: string | null): Partial<Record<LinkRel, string>> {
  const links: Partial<Record<LinkRel, string>> = {};
  if (header === null) return links;
  for (const part of header.split(",")) {
    const idx = part.indexOf(";");
    if (idx < 0) continue;
    const relPart = part.slice(idx + 1);
    const url = part.slice(0, idx).trim().replace(/^</, "").replace(/>$/, "");
    const rel = LINK_RELS.find((r) => relPart.includes(`rel="${r}"`));
    if (rel !== undefined) links[rel] = url;
  }
  return links;
}

export interface ApiResult<T> {
  data: T;
  links: Partial<Record<LinkRel, string>>;
  total: number | null;
  response: Response;
}

/**
 * Thin fetch wrapper for the BFF: JSON in/out, problem+json → typed ApiError,
 * Link-header pagination surfaced on the result.
 */
export async function api<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  const headers = new Headers(init?.headers);
  if (!headers.has("accept")) headers.set("accept", "application/json");
  if (!headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(path, { ...init, headers });
  if (!response.ok) {
    const fallback: Problem = {
      type: "about:blank",
      title: response.statusText || "Request failed",
      status: response.status,
    };
    const body: unknown = await response.json().catch(() => null);
    throw new ApiError(
      body === null ? fallback : { ...fallback, ...(body as Partial<Problem>) },
    );
  }
  const totalHeader = response.headers.get("x-total-count");
  return {
    data: (await response.json()) as T,
    links: parseLinkHeader(response.headers.get("link")),
    total: totalHeader === null ? null : Number(totalHeader),
    response,
  };
}
