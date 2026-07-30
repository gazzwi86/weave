import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import {
  QueryFormSchema,
  QueryRequestSchema,
  type QueryForm,
} from "@/lib/schemas/query";
import { checkQuery, guardedQuery, QueryTimeoutError } from "@/lib/sparql/guarded";

/**
 * POST /api/v1/query — run a read-only SPARQL query against the projected store.
 *
 * .SPEC.md §5 asks Query for "a SPARQL escape hatch for experts"; §7 requires that
 * path be structurally read-only. Both are already true in `lib/sparql/store.ts`
 * (`query()` never touches `Store.update`, and oxigraph's *Query* grammar has no
 * INSERT/DELETE production at all) — this route only exposes it. Every write in the
 * product still goes through the proposal grammar.
 *
 * POST, not GET with `?query=`: a query can carry business detail, and the repo's
 * rule is that nothing sensitive goes in a URL where it lands in access logs.
 *
 * Quads live in named graphs (a named graph is a branch), so the default graph is
 * empty by design — a query must say `GRAPH <urn:weave:graph:main> { … }`. The route
 * deliberately does NOT inject that clause: rewriting a caller's query would break
 * ones that already carry GRAPH/FROM and would muddy "a caller query can never
 * write". The Ask surface warns instead, in front of the user.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = QueryRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The query request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  const { sparql } = parsed.data;
  const checked = checkQuery(sparql);
  if (!checked.ok) {
    return problem("validationFailed", { detail: checked.detail, instance });
  }

  const form: QueryForm = QueryFormSchema.parse(checked.form);
  try {
    // Killable executor (P5 decisions): oxigraph cannot be interrupted in-process,
    // so the query runs in a forked child that is SIGKILLed past its time budget.
    const response = await guardedQuery(sparql, form);
    return Response.json(response);
  } catch (e) {
    if (e instanceof QueryTimeoutError) {
      return problem("validationFailed", { detail: e.message, instance });
    }
    /*
     * The parser's message IS the useful answer here ("error at 2:30: expected …"),
     * and it describes the caller's own input, not the server's internals — so unlike
     * `apiError`, this one is returned rather than swallowed into a 500.
     */
    return problem("validationFailed", {
      detail: `The store could not run this query: ${e instanceof Error ? e.message : String(e)}`,
      instance,
    });
  }
});
