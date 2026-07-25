// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { anonReq, expectProblem, jsonOf, req } from "../api/test-utils";

import { resetChaos, withChaos } from "./index";

const handler = withChaos(() => Response.json({ ok: true }));
const call = (): Promise<Response> => Promise.resolve(handler(req("/api/v1/x")));

async function faultSequence(n: number): Promise<string[]> {
  resetChaos();
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const res = await call();
    out.push(res.headers.get("x-chaos") ?? `ok:${String(res.status)}`);
  }
  return out;
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetChaos();
});

describe("authentication", () => {
  it("refuses a request with no session with a 401 problem document", async () => {
    const res = await handler(anonReq("/api/v1/x"));
    const body = await expectProblem(res, 401, "https://weave.dev/problems/unauthorized");
    expect(body.instance).toBe("/api/v1/x");
  });

  it("does not run the handler, or chaos, for an anonymous caller", async () => {
    vi.stubEnv("CHAOS", "high");
    vi.stubEnv("CHAOS_SEED", "weave-demo");
    vi.stubEnv("CHAOS_MAX_DELAY_MS", "5");
    const spy = vi.fn(() => Response.json({ ok: true }));
    resetChaos();
    for (let i = 0; i < 40; i++) {
      const res = await withChaos(spy)(anonReq("/api/v1/x"));
      expect(res.status).toBe(401);
      expect(res.headers.get("x-chaos")).toBeNull();
    }
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("chaos middleware", () => {
  it("CHAOS=off (default) is a pure passthrough", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("x-chaos")).toBeNull();
  });

  it("is deterministic under CHAOS_SEED — same seed, same fault sequence", async () => {
    vi.stubEnv("CHAOS", "high");
    vi.stubEnv("CHAOS_SEED", "weave-demo");
    vi.stubEnv("CHAOS_MAX_DELAY_MS", "5");
    const a = await faultSequence(40);
    const b = await faultSequence(40);
    expect(a).toEqual(b);
    expect(a.some((x) => x !== "ok:200")).toBe(true); // high mode injects within 40 calls
  });

  it("injected errors are RFC 9457 problems flagged chaos:true with x-chaos header", async () => {
    vi.stubEnv("CHAOS", "high");
    vi.stubEnv("CHAOS_SEED", "weave-demo");
    vi.stubEnv("CHAOS_MAX_DELAY_MS", "5");
    resetChaos();
    for (let i = 0; i < 80; i++) {
      const res = await call();
      const fault = res.headers.get("x-chaos");
      if (fault !== null && !fault.startsWith("latency")) {
        expect(res.headers.get("content-type")).toContain("application/problem+json");
        const body = await jsonOf<{ chaos?: boolean; status: number }>(res);
        expect(body.chaos).toBe(true);
        expect([400, 500, 504]).toContain(body.status);
        return;
      }
    }
    throw new Error("no error fault within 80 seeded high-chaos calls");
  });

  it("latency faults still return the real response, annotated", async () => {
    vi.stubEnv("CHAOS", "high");
    vi.stubEnv("CHAOS_SEED", "weave-demo");
    vi.stubEnv("CHAOS_MAX_DELAY_MS", "5");
    resetChaos();
    for (let i = 0; i < 80; i++) {
      const res = await call();
      const fault = res.headers.get("x-chaos");
      if (fault?.startsWith("latency") === true) {
        expect(res.status).toBe(200);
        expect(await jsonOf<{ ok: boolean }>(res)).toEqual({ ok: true });
        return;
      }
    }
    throw new Error("no latency fault within 80 seeded high-chaos calls");
  });
});
