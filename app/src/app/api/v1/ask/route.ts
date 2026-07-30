import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { complete, NoModelKeyError } from "@/lib/ai/anthropic";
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

/** Model output sometimes arrives fenced; the query is what's inside. */
function unfence(text: string): string {
  const t = text.trim();
  if (!t.startsWith("```")) return t;
  return t
    .replace(/^```\w*\n/, "")
    .replace(/\n?```$/, "")
    .trim();
}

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
    let sparql = unfence(await complete(generate.meta.model, generate.text));
    let repaired = false;

    let outcome = await run(sparql);
    if (!outcome.ok && outcome.error !== undefined) {
      const repair = await renderPrompt("nl2sparql.repair", {
        question,
        failed_query: sparql,
        error: outcome.error,
      });
      const fixed = unfence(await complete(repair.meta.model, repair.text));
      repaired = true;
      if (fixed !== "CANNOT_REPAIR") {
        sparql = fixed;
        outcome = await run(sparql);
      }
    }

    const body: AskResponse = { sparql, repaired };
    if (outcome.ok && outcome.result !== undefined) {
      body.result = outcome.result;
      if (isEmpty(outcome.result)) {
        // Honest empties: the graph is thin (6 of 43 nodes carry a description) —
        // say so instead of letting an empty table read as a broken query.
        body.note =
          "The query ran but the model holds no data matching it — likely a " +
          "coverage gap in the graph rather than a wrong question.";
      }
    } else {
      body.note = `The generated query could not run: ${outcome.error ?? "unknown error"}`;
    }
    return Response.json(body);
  } catch (e) {
    if (e instanceof NoModelKeyError) {
      return problem("validationFailed", { detail: e.message, instance });
    }
    throw e;
  }
});
