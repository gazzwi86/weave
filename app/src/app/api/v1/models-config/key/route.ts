import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { setProviderKey } from "@/lib/ai/keys";
import { withChaos } from "@/lib/chaos";
import { SetKeyRequestSchema, type SetKeyResponse } from "@/lib/schemas/ask";

/**
 * POST /api/v1/models-config/key — connect (or with apiKey: null, disconnect) a
 * provider's BYO key. Owner-only via ROUTE_PERMISSIONS ("settings:manage"); the
 * key is encrypted at rest (src/lib/ai/keys.ts) and never echoed back.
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
  const { provider, apiKey } = parsed.data;
  const found = await setProviderKey(provider, apiKey);
  if (!found) {
    return problem("notFound", { detail: `No provider named '${provider}'.`, instance });
  }
  const body: SetKeyResponse = {
    provider,
    status: apiKey === null ? "available" : "connected",
  };
  return Response.json(body);
});
