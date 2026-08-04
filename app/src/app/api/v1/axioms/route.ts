import { withChaos } from "@/lib/chaos";
import type { AxiomKind, AxiomsResponse } from "@/lib/schemas/reason";
import { AxiomKindSchema } from "@/lib/schemas/reason";
import { listAxioms } from "@/lib/reason/store";

function parseKind(raw: string | null): AxiomKind | undefined {
  if (raw === null) return undefined;
  const parsed = AxiomKindSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

function parseEnabled(raw: string | null): boolean | undefined {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return undefined;
}

/**
 * GET /api/v1/axioms — the stored axiom registry (checks, derivations,
 * vocabulary — axioms-and-reasoner.md §5), optionally filtered by kind/enabled.
 * Ungated (§19.3 task 11): every role reads everything, same as every other
 * GET on this surface.
 */
export const GET = withChaos(async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  const enabled = parseEnabled(url.searchParams.get("enabled"));
  const body: AxiomsResponse = { axioms: await listAxioms({ kind, enabled }) };
  return Response.json(body);
});
