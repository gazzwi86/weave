/**
 * Test helper for chaos-seeded route tests. Not shipped UI code — lives beside
 * the middleware so every route test exercises the same deterministic path.
 */
import { resetChaos } from "./index";

/** Run under deterministic high-chaos and return the first injected fault response. */
export async function firstChaosFault(
  call: () => Response | Promise<Response>,
  seed = "route-test",
): Promise<Response> {
  const prev = {
    CHAOS: process.env.CHAOS,
    CHAOS_SEED: process.env.CHAOS_SEED,
    CHAOS_MAX_DELAY_MS: process.env.CHAOS_MAX_DELAY_MS,
  };
  process.env.CHAOS = "high";
  process.env.CHAOS_SEED = seed;
  process.env.CHAOS_MAX_DELAY_MS = "10";
  resetChaos();
  try {
    for (let i = 0; i < 80; i++) {
      const res = await call();
      if (res.headers.get("x-chaos") !== null) return res;
    }
    throw new Error("no chaos fault injected in 80 seeded calls — rates broken?");
  } finally {
    if (prev.CHAOS === undefined) delete process.env.CHAOS;
    else process.env.CHAOS = prev.CHAOS;
    if (prev.CHAOS_SEED === undefined) delete process.env.CHAOS_SEED;
    else process.env.CHAOS_SEED = prev.CHAOS_SEED;
    if (prev.CHAOS_MAX_DELAY_MS === undefined) delete process.env.CHAOS_MAX_DELAY_MS;
    else process.env.CHAOS_MAX_DELAY_MS = prev.CHAOS_MAX_DELAY_MS;
    resetChaos();
  }
}
