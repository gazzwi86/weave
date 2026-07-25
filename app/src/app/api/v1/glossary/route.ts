import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { GlossaryResponse } from "@/lib/schemas/terms";

/** GET /api/v1/glossary — Glossary page slice: terms + coverage gaps (derived). */
export const GET = withChaos((): Response => {
  const covered = new Set(db.terms.flatMap((t) => t.entities));
  const body: GlossaryResponse = {
    terms: db.terms,
    gaps: db.graph.nodes
      .filter((n) => !covered.has(n.id))
      .map((n) => ({ id: n.id, name: n.name, kind: n.kind })),
  };
  return Response.json(body);
});
