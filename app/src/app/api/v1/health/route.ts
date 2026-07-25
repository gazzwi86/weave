import { CHAOS_RATES, chaosMode } from "@/lib/chaos";

/** GET /api/v1/health — liveness + active chaos mode (dev-visible indicator). */
export function GET(): Response {
  const mode = chaosMode();
  return Response.json({
    status: "ok",
    chaos: {
      mode,
      seeded: Boolean(process.env.CHAOS_SEED),
      rates: mode === "off" ? null : CHAOS_RATES[mode],
    },
  });
}
