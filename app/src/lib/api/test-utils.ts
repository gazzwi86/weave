/** Shared helpers for BFF route tests (kept out of coverage — src/ui only). */

/*
 * Every /api/v1 route requires a session (withChaos → requireSession), so the request
 * builders carry one by default and the tests read as "an authenticated caller does X".
 * It is spread first: a caller passing its own headers still gets the cookie, and can
 * still drop it with `{ cookie: "" }` to exercise the 401 (see anonReq).
 * test/auth-fixture.ts is what turns the cookie into a session with no database.
 */
const SESSION_COOKIE = "better-auth.session_token=test-session";

/**
 * The cookie header for a caller holding `role` — `asRole("reader")` reads as the
 * sentence it is. Without it a request carries the fixture's default, which is `reader`:
 * the LEAST privileged role, deliberately. It used to be `owner,steward`, and that meant
 * every success-case assertion would have passed with the permission matrix opened wide.
 * A test that needs to succeed must now name the role it needs.
 * `test/auth-fixture.ts` is what turns the second cookie into a `member.role` value.
 */
export const asRole = (role: string): { cookie: string } => ({
  cookie: `${SESSION_COOKIE}; weave-test-role=${role}`,
});

/**
 * The cookie header for a caller whose `member.id` is `id` rather than the fixture's
 * default ("gareth") — for tests that assert a per-member boundary, e.g. notification
 * read-state (test/auth-fixture.ts sessionMemberId reads `weave-test-member`).
 */
export const asMember = (id: string): { cookie: string } => ({
  cookie: `${SESSION_COOKIE}; weave-test-member=${id}`,
});

const authed = (init?: RequestInit): Headers => {
  const headers = new Headers(init?.headers);
  if (!headers.has("cookie")) headers.set("cookie", SESSION_COOKIE);
  return headers;
};

export const req = (path: string, init?: RequestInit): Request =>
  new Request(`https://test.local${path}`, { ...init, headers: authed(init) });

/** Same request with no session — for asserting the 401 problem document. */
export const anonReq = (path: string, init?: RequestInit): Request =>
  new Request(`https://test.local${path}`, init);

export const jsonReq = (
  path: string,
  method: string,
  body: unknown,
  headers?: Record<string, string>,
): Request =>
  new Request(`https://test.local${path}`, {
    method,
    body: JSON.stringify(body),
    headers: authed({ headers: { "content-type": "application/json", ...headers } }),
  });

export const jsonOf = async <T>(res: Response): Promise<T> => (await res.json()) as T;

export const ctx = <P extends object>(params: P): { params: Promise<P> } => ({
  params: Promise.resolve(params),
});

export interface SseEvent {
  event: string;
  data: unknown;
}

/**
 * Drains an SSE `Response` body to `{event, data}[]`. Keep-alive pings (`: ping`)
 * carry neither line and are dropped, which is what every caller wants — no
 * suite should have to know the ping interval.
 */
export const sseEvents = async (res: Response): Promise<SseEvent[]> => {
  const text = await res.text();
  const out: SseEvent[] = [];
  for (const block of text.split("\n\n")) {
    const eventLine = /^event: (.+)$/m.exec(block);
    const dataLine = /^data: (.+)$/m.exec(block);
    if (eventLine !== null && dataLine !== null) {
      out.push({ event: eventLine[1], data: JSON.parse(dataLine[1]) as unknown });
    }
  }
  return out;
};

export interface ProblemBody {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: { path: string; message: string }[];
  chaos?: boolean;
}

export const expectProblem = async (
  res: Response,
  status: number,
  type: string,
): Promise<ProblemBody> => {
  if (res.status !== status)
    throw new Error(`expected ${String(status)}, got ${String(res.status)}`);
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/problem+json"))
    throw new Error(`not problem+json: ${ct}`);
  const body = await jsonOf<ProblemBody>(res);
  if (body.type !== type)
    throw new Error(`expected problem type ${type}, got ${body.type}`);
  return body;
};
