import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { probeProvider } from "@/lib/ai/catalog";
import { getProviderBaseUrl, replaceProviderModels, setProviderKey } from "@/lib/ai/keys";
import { withChaos } from "@/lib/chaos";
import { SetKeyRequestSchema, type SetKeyResponse } from "@/lib/schemas/ask";

/**
 * POST /api/v1/models-config/key — connect (or with apiKey: null, disconnect) a
 * provider. Owner-only via ROUTE_PERMISSIONS ("settings:manage"); the key is
 * encrypted at rest (src/lib/ai/keys.ts) and never echoed back. apiKey omitted
 * connects keyless — base-URL providers (Ollama, gateways) only.
 *
 * Connecting also probes the provider (src/lib/ai/catalog.ts) and, when it
 * answers, stores its live model catalogue — those models are what the tier
 * pickers offer (0021). A failed probe still stores the key (Add saves
 * untested, the drawer's Test button is the live check); it just leaves the
 * catalogue empty and the latency unmeasured.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = SetKeyRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The key request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const { provider, apiKey, baseUrl } = parsed.data;

  if (apiKey === null) {
    const found = await setProviderKey(provider, null);
    if (!found) {
      return problem("notFound", {
        detail: `No provider named '${provider}'.`,
        instance,
      });
    }
    const body: SetKeyResponse = { provider, status: "available" };
    return Response.json(body);
  }

  const probeUrl = baseUrl ?? (await getProviderBaseUrl(provider)) ?? undefined;
  if (apiKey === undefined && probeUrl === undefined) {
    return problem("validationFailed", {
      detail: `${provider} needs an API key — only base-URL providers connect keyless.`,
      instance,
      errors: [{ path: "apiKey", message: "Paste an API key for this provider." }],
    });
  }
  const probe = await probeProvider(provider, { apiKey, baseUrl: probeUrl });
  const found = await setProviderKey(provider, apiKey, {
    baseUrl,
    latencyMs: probe.latencyMs,
  });
  if (!found) {
    return problem("notFound", { detail: `No provider named '${provider}'.`, instance });
  }
  if (probe.status === "connected") {
    await replaceProviderModels(provider, probe.models, undefined, probe.parameterSizesB);
  }
  const body: SetKeyResponse = {
    provider,
    status: "connected",
    modelCount: probe.status === "connected" ? probe.models.length : 0,
  };
  return Response.json(body);
});
