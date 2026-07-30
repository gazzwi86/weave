/**
 * Chaos monkey for the BFF — env-driven fault injection so the frontend's
 * unhappy paths get exercised for real.
 *
 *   CHAOS=off|low|high   fault mode (default off)
 *   CHAOS_SEED=<any>     deterministic run — same seed, same fault sequence
 *
 * Injected faults (per request, one of):
 *   validation → 400 problem+json (validation-failed, chaos:true)
 *   server     → 500 problem+json (internal, chaos:true)
 *   timeout    → holds the request ~8s, then 504 problem+json (gateway-timeout)
 *   latency    → 200–4000ms delay, then the real response
 *
 * Every injected fault sets an `x-chaos: <fault>` response header.
 * GET /api/v1/health reports the active mode and rates.
 */
import { apiError, requirePermission, requireSession } from "../api/handler";
import { problem } from "../api/problems";

export type ChaosMode = "off" | "low" | "high";

export interface ChaosRates {
  validation: number;
  server: number;
  timeout: number;
  latency: number;
  latencyMs: [number, number];
}

export const CHAOS_RATES: Record<Exclude<ChaosMode, "off">, ChaosRates> = {
  low: {
    validation: 0.02,
    server: 0.03,
    timeout: 0.01,
    latency: 0.1,
    latencyMs: [200, 1200],
  },
  high: {
    validation: 0.08,
    server: 0.1,
    timeout: 0.05,
    latency: 0.35,
    latencyMs: [200, 4000],
  },
};

const TIMEOUT_HOLD_MS = 8000;

/** CHAOS_MAX_DELAY_MS clamps injected sleeps (latency + timeout hold) — mainly for tests. */
function clampDelay(ms: number): number {
  const cap = Number(process.env.CHAOS_MAX_DELAY_MS);
  return Number.isFinite(cap) && cap > 0 ? Math.min(ms, cap) : ms;
}

export function chaosMode(): ChaosMode {
  const raw = process.env.CHAOS;
  return raw === "low" || raw === "high" ? raw : "off";
}

/* ---- seeded RNG (mulberry32 over an FNV-1a hash of the seed) ---- */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Per-path monotonic counter → the Nth call to a route is reproducible under a seed.
 * ponytail: module-level Map, per-process only — determinism ("same CHAOS_SEED ⇒
 * same fault sequence") holds within one process. A horizontally-scaled deployment
 * (web/worker split, `>1` task) gives each process its own counter and silently
 * breaks the "same seed" claim; upgrade path is shared counter storage (Postgres/Redis).
 */
const callCounts = new Map<string, number>();

/** Test hook: reset the deterministic sequence. */
export function resetChaos(): void {
  callCounts.clear();
}

function nextRng(pathname: string): () => number {
  const seed = process.env.CHAOS_SEED;
  if (seed === undefined || seed === "") return Math.random;
  const n = (callCounts.get(pathname) ?? 0) + 1;
  callCounts.set(pathname, n);
  return mulberry32(fnv1a(`${seed}:${pathname}:${String(n)}`));
}

type Fault =
  { kind: "validation" | "server" | "timeout" } | { kind: "latency"; ms: number } | null;

function decideFault(rng: () => number): Fault {
  const mode = chaosMode();
  if (mode === "off") return null;
  const r = CHAOS_RATES[mode];
  const roll = rng();
  if (roll < r.timeout) return { kind: "timeout" };
  if (roll < r.timeout + r.server) return { kind: "server" };
  if (roll < r.timeout + r.server + r.validation) return { kind: "validation" };
  if (roll < r.timeout + r.server + r.validation + r.latency) {
    const [lo, hi] = r.latencyMs;
    return { kind: "latency", ms: Math.round(lo + rng() * (hi - lo)) };
  }
  return null;
}

const sleep = (ms: number): Promise<void> => new Promise((res) => setTimeout(res, ms));

function chaosProblem(
  kind: "validation" | "server" | "timeout",
  instance: string,
): Response {
  if (kind === "validation") {
    return problem("validationFailed", {
      detail: "Chaos-injected validation failure — retry the request.",
      instance,
      chaos: true,
      headers: { "x-chaos": "validation" },
    });
  }
  if (kind === "server") {
    return problem("internal", {
      detail: "Chaos-injected server error — retry the request.",
      instance,
      chaos: true,
      headers: { "x-chaos": "server" },
    });
  }
  return problem("gatewayTimeout", {
    detail: `Chaos-injected timeout — the request was held for ${String(TIMEOUT_HOLD_MS)}ms.`,
    instance,
    chaos: true,
    headers: { "x-chaos": "timeout" },
  });
}

type Handler<A extends unknown[]> = (
  req: Request,
  ...args: A
) => Response | Promise<Response>;

/**
 * Every route goes through here, so this is also where a thrown error becomes the
 * RFC 9457 document §8 requires — including the ones the store raises when Postgres
 * is unreachable. Doing it per route was 19 copies of the same try/catch, and the
 * copy someone forgot would answer an outage with Next's HTML error page.
 */
async function run<A extends unknown[]>(
  handler: Handler<A>,
  req: Request,
  args: A,
): Promise<Response> {
  try {
    return await handler(req, ...args);
  } catch (e) {
    return apiError(e, new URL(req.url).pathname);
  }
}

/**
 * Wrap a route handler with authentication, authorisation and per-request fault injection.
 *
 * This wrapper — not src/lib/api/handler.ts, which is a module of helpers — is what
 * every /api/v1 route actually goes through, so it is the one place the session and
 * permission checks belong: a route cannot opt out of them without opting out of chaos
 * and error handling too, which `e2e/api/contracts.spec.ts` notices. `requirePermission`
 * is fail-closed on a mutating path it does not recognise, so the failure mode of a new
 * route is a 403, not an open endpoint (see src/lib/auth/access.ts).
 *
 * The single route that does not use it is GET /api/v1/health, and that is
 * the whole exception list: a liveness probe an orchestrator calls with no cookie must
 * answer before anyone is signed in. Nothing else is exempt — /api/auth/* is Better
 * Auth's own surface and outside /api/v1 entirely, and public/openapi.json is a static
 * file served by the public/ path, not a route.
 *
 * Both checks run before decideFault so a refused caller gets its 401/403 and never a
 * chaos 500/504 (and never reaches the handler on the latency path); nextRng is not
 * advanced, so a seeded fault sequence for permitted traffic is unchanged.
 *
 * Failure direction: a new route that forgets withChaos is both unauthenticated and
 * un-error-wrapped. That was already true of the error wrapping; nothing here makes it
 * worse, and e2e/api/contracts.spec.ts is what catches it.
 */
export function withChaos<A extends unknown[]>(handler: Handler<A>): Handler<A> {
  return async (req: Request, ...args: A): Promise<Response> => {
    const denied = (await requireSession(req)) ?? (await requirePermission(req));
    if (denied !== null) return denied;
    const url = new URL(req.url);
    const fault = decideFault(nextRng(url.pathname));
    if (fault === null) return run(handler, req, args);
    if (fault.kind === "latency") {
      await sleep(clampDelay(fault.ms));
      const res = await run(handler, req, args);
      const headers = new Headers(res.headers);
      headers.set("x-chaos", `latency;ms=${String(fault.ms)}`);
      return new Response(res.body, { status: res.status, headers });
    }
    // Mock-only simplification: on a timeout fault the real handler is never
    // called, so a "timed-out" mutation here always had no side effect. Real
    // gateway timeouts are ambiguous (the upstream write might have landed) —
    // don't treat this path as evidence idempotency handles that ambiguous case.
    if (fault.kind === "timeout") await sleep(clampDelay(TIMEOUT_HOLD_MS));
    return chaosProblem(fault.kind, url.pathname);
  };
}
