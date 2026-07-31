import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { probeKey } from "@/lib/ai/anthropic";
import { withChaos } from "@/lib/chaos";
import { TestKeyRequestSchema, type TestKeyResponse } from "@/lib/schemas/ask";

/**
 * Providers with a real, wired probe. Only Anthropic has an SDK client in this
 * codebase (src/lib/ai/anthropic.ts's own header: BYO-key is Anthropic-default,
 * a second provider earns a rethink, not a parameter). Every other catalogue
 * entry answers `not-wired` rather than faking a result.
 */
const PROBEABLE = new Set(["Anthropic"]);

/**
 * POST /api/v1/models-config/test — Owner-only via ROUTE_PERMISSIONS
 * ("settings:manage", same tier as .../key). Makes one real, cheap call against
 * the SUPPLIED key and reports the true outcome. Persists nothing — the key
 * route is the only storage path — and never echoes the key back.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = TestKeyRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The test request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const { provider, apiKey } = parsed.data;
  if (!PROBEABLE.has(provider)) {
    const body: TestKeyResponse = {
      provider,
      status: "not-wired",
      detail: `Weave cannot test ${provider} live yet — Add provider still saves the key untested.`,
    };
    return Response.json(body);
  }
  const probe = await probeKey(apiKey);
  const body: TestKeyResponse = { provider, ...probe };
  return Response.json(body);
});
