import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { probeProvider } from "@/lib/ai/catalog";
import { getProviderBaseUrl } from "@/lib/ai/keys";
import { withChaos } from "@/lib/chaos";
import { TestKeyRequestSchema, type TestKeyResponse } from "@/lib/schemas/ask";

/**
 * POST /api/v1/models-config/test — Owner-only via ROUTE_PERMISSIONS
 * ("settings:manage", same tier as .../key). Makes one real, cheap call against
 * the SUPPLIED key (or keyless, for base-URL providers) and reports the true
 * outcome. Persists nothing — the key route is the only storage path — and
 * never echoes the key back. Providers with neither a wired probe nor a base
 * URL answer `not-wired`, an honest non-result (src/lib/ai/catalog.ts).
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
  const { provider, apiKey, baseUrl } = parsed.data;
  const probeUrl = baseUrl ?? (await getProviderBaseUrl(provider)) ?? undefined;
  const probe = await probeProvider(provider, { apiKey, baseUrl: probeUrl });
  const body: TestKeyResponse = {
    provider,
    status: probe.status,
    detail: probe.detail,
  };
  return Response.json(body);
});
