import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { getPool } from "@/lib/db/pool";
import { importRdf, ImportError } from "@/lib/import/rdf";
import { RdfImportRequestSchema, type RdfImportResult } from "@/lib/schemas/import";

/**
 * POST /api/v1/import/rdf — Weave reads its own export (axioms-and-reasoner.md
 * §19.11, Phase 8): a Turtle/N-Triples/RDF-XML/OWL file parses through oxigraph and
 * stages EVERY triple as `proposal_change` rows on one new branch. Nothing here ever
 * touches `urn:weave:graph:main` or a `urn:weave:policy:*` graph directly — a human
 * merges like any other proposal.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = RdfImportRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The import request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  const actor = await sessionActor(req);
  try {
    const result: RdfImportResult = await importRdf(getPool(), {
      filename: parsed.data.filename,
      text: parsed.data.text,
      author: actor,
    });
    return Response.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof ImportError) {
      return problem("validationFailed", { detail: e.message, instance });
    }
    // The parser's own message names the caller's malformed input, not a server
    // fault — same call as /api/v1/query on a bad SPARQL string.
    return problem("validationFailed", {
      detail: `'${parsed.data.filename}' did not parse: ${e instanceof Error ? e.message : String(e)}`,
      instance,
    });
  }
});
