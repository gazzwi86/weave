import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { complete, isAiConfigError, unfence } from "@/lib/ai/complete";
import { withChaos } from "@/lib/chaos";
import { renderPrompt } from "@/lib/prompts";
import { AskRequestSchema, type AskResponse } from "@/lib/schemas/ask";
import { QueryFormSchema } from "@/lib/schemas/query";
import { checkQuery, guardedQuery, QueryTimeoutError } from "@/lib/sparql/guarded";
import { ontologySummary, PROMPT_PREFIXES } from "@/lib/store/ontology";

/**
 * POST /api/v1/ask — plain language in, an inspectable generated SPARQL query out
 * (§5 Query; §10 P5 decisions). The loop is deliberately shallow: generate, run,
 * ONE repair on an engine error, then stop and show the failure — a longer loop
 * hides prompt weaknesses the user is trying to tune out (prompts/nl2sparql.*.md).
 * Empty results are a data-coverage statement, never a retry.
 */

interface RunOutcome {
  ok: boolean;
  result?: NonNullable<AskResponse["result"]>;
  error?: string;
}

async function run(sparql: string): Promise<RunOutcome> {
  const checked = checkQuery(sparql);
  if (!checked.ok) return { ok: false, error: checked.detail };
  try {
    return {
      ok: true,
      result: await guardedQuery(sparql, QueryFormSchema.parse(checked.form)),
    };
  } catch (e) {
    if (e instanceof QueryTimeoutError) return { ok: false, error: e.message };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

const isEmpty = (result: NonNullable<AskResponse["result"]>): boolean =>
  (result.rows?.length ?? 0) === 0 &&
  (result.triples?.length ?? 0) === 0 &&
  result.boolean !== true;

// Models routinely omit PREFIX declarations despite the prompt, or the ontology
// summary listing them — prompt hardening here is a treadmill, so prepend them
// unconditionally rather than sniffing for existing PREFIX lines. SPARQL 1.1
// says the last declaration of a prefix wins, so re-declaring one the model
// already emitted is legal, which makes the unconditional prepend both smaller
// and more robust than a "does it already have PREFIX" check. Must run before
// checkQuery so the read-only guard still inspects the query's real form.
const withPrefixes = (sparql: string): string => `${PROMPT_PREFIXES}\n${sparql}`;

const hasGraphClause = (sparql: string): boolean => /\bGRAPH\b/i.test(sparql);

/** The note for an empty-but-successful result: an honest empty, or an unscoped query. */
const emptyResultNote = (sparql: string): string =>
  hasGraphClause(sparql)
    ? // Honest empties: the graph is thin (6 of 43 nodes carry a description) —
      // say so instead of letting an empty table read as a broken query.
      "The query ran but the model holds no data matching it — likely a " +
      "coverage gap in the graph rather than a wrong question."
    : // A query with no GRAPH clause reads the (empty) default graph — that
      // reads as "no data" but is actually "wrong query shape"; reporting it
      // as a data-coverage gap would be silently wrong.
      "The query did not scope to the main graph (no GRAPH clause), so it " +
      "can't see the instance data — that's a malformed query, not thin data.";

export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = AskRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The question did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const { question } = parsed.data;

  try {
    const summary = await ontologySummary();
    const generate = await renderPrompt("nl2sparql.generate", {
      question,
      ontology_summary: summary,
      prefixes: PROMPT_PREFIXES,
    });
    let sparql = withPrefixes(
      unfence((await complete(generate.meta.tier, generate.text)).text),
    );
    let repaired = false;

    let outcome = await run(sparql);
    if (!outcome.ok && outcome.error !== undefined) {
      const repair = await renderPrompt("nl2sparql.repair", {
        question,
        failed_query: sparql,
        error: outcome.error,
        prefixes: PROMPT_PREFIXES,
      });
      const fixed = unfence((await complete(repair.meta.tier, repair.text)).text);
      repaired = true;
      if (fixed !== "CANNOT_REPAIR") {
        sparql = withPrefixes(fixed);
        outcome = await run(sparql);
      }
    }

    const body: AskResponse = { sparql, repaired };
    if (outcome.ok && outcome.result !== undefined) {
      body.result = outcome.result;
      if (isEmpty(outcome.result)) {
        body.note = emptyResultNote(sparql);
      }
    } else {
      body.note = `The generated query could not run: ${outcome.error ?? "unknown error"}`;
    }
    return Response.json(body);
  } catch (e) {
    if (isAiConfigError(e)) {
      return problem("validationFailed", { detail: e.message, instance });
    }
    throw e;
  }
});
