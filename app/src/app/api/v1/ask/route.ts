import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { streamComplete, unfence } from "@/lib/ai/complete";
import { modelTools } from "@/lib/ai/tools";
import { sessionPrincipal } from "@/lib/api/handler";
import { sseResponse, type SseSender } from "@/lib/api/sse";
import { withChaos } from "@/lib/chaos";
import { getPool } from "@/lib/db/pool";
import type { AgentPrincipal } from "@/lib/mcp/tokens";
import { renderPrompt } from "@/lib/prompts";
import {
  AskRequestSchema,
  type AskPhaseEvent,
  type AskResponse,
  type AskToolEvent,
} from "@/lib/schemas/ask";
import { QueryFormSchema } from "@/lib/schemas/query";
import { checkQuery, guardedQuery, QueryTimeoutError } from "@/lib/sparql/guarded";
import { unknownVocabulary, unknownVocabularyError } from "@/lib/sparql/vocabulary";
import {
  ontologyIndex,
  ontologyVocabulary,
  type OntologyVocabulary,
  PROMPT_PREFIXES,
} from "@/lib/store/ontology";

/**
 * POST /api/v1/ask — plain language in, an inspectable generated SPARQL query out
 * (§5 Query; §10 P5 decisions). The loop is deliberately shallow: generate, run,
 * ONE repair, then stop and show the failure — a longer loop hides prompt
 * weaknesses the user is trying to tune out (prompts/nl2sparql.*.md). A repair is
 * triggered by either of two failures: the engine throwing, or the query parsing
 * and running clean but referencing weave:/bellbird: vocabulary the ontology does
 * not define (a 14B model inventing a plausible class name) — both get the one
 * repair attempt, never more. Empty results are a data-coverage statement, never
 * a retry, unless the vocabulary check names the real culprit instead.
 *
 * THE MODEL LOOKS THE ONTOLOGY UP. Both prompts declare graph tools (`tools:`
 * frontmatter — search, get_entity, neighborhood, glossary_lookup, list_axioms)
 * and are handed an INDEX of names and IRIs rather than the full summary, because
 * a model given every note and every domain/range learns that it already has
 * everything and never calls a tool. This route's three hand-written guards —
 * `withPrefixes`, `unknownVocabulary`, and the "did not scope to the main graph"
 * note — all exist because the model previously could not look anything up. They
 * stay, demoted: they are now the net under a model that CAN check and didn't,
 * not the only thing standing between a 14B guess and the user.
 *
 * The loop is unchanged; what changed is that it REPORTS. Generation on a local
 * 14B model takes 10–120s, and a static "Asking…" button makes a hung model
 * indistinguishable from a slow one, so this answers `text/event-stream`: the
 * query streams as it is written, and each step of the loop announces itself.
 * The event contract lives with the payload schemas in `@/lib/schemas/ask`.
 * Only request validation still answers problem+json — it happens before the
 * stream opens. Everything after it, including the "connect a key" degraded
 * state, arrives as a terminal `error` event with `recoverable: true`.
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
// index listing them — prompt hardening here is a treadmill, so prepend them
// unconditionally rather than sniffing for existing PREFIX lines. SPARQL 1.1
// says the last declaration of a prefix wins, so re-declaring one the model
// already emitted is legal, which makes the unconditional prepend both smaller
// and more robust than a "does it already have PREFIX" check. Must run before
// checkQuery so the read-only guard still inspects the query's real form.
const withPrefixes = (sparql: string): string => `${PROMPT_PREFIXES}\n${sparql}`;

const hasGraphClause = (sparql: string): boolean => /\bGRAPH\b/i.test(sparql);

/** The note for an empty-but-successful result: an honest empty, an unscoped
 * query, or — after the repair pass had its one shot and the query still
 * references made-up vocabulary — the real culprit named outright. */
const emptyResultNote = (sparql: string, unknown: string[]): string => {
  if (unknown.length > 0) {
    // The repair pass already had its one attempt and either couldn't fix
    // this or replaced it with more invented vocabulary — say what's
    // actually wrong instead of blaming graph coverage for a term that was
    // never in the ontology to begin with.
    const verb = unknown.length === 1 ? "isn't" : "aren't";
    return `${unknown.join(", ")} ${verb} a class or connector in this ontology — that's why the query holds no data, not a coverage gap.`;
  }
  return hasGraphClause(sparql)
    ? // Honest empties: the graph is thin (6 of 43 nodes carry a description) —
      // say so instead of letting an empty table read as a broken query.
      "The query ran but the model holds no data matching it — likely a " +
        "coverage gap in the graph rather than a wrong question."
    : // A query with no GRAPH clause reads the (empty) default graph — that
      // reads as "no data" but is actually "wrong query shape"; reporting it
      // as a data-coverage gap would be silently wrong.
      "The query did not scope to the main graph (no GRAPH clause), so it " +
        "can't see the instance data — that's a malformed query, not thin data.";
};

/** Runs a query and, if it ran clean, checks its weave:/bellbird: vocabulary
 * against the ontology in the same step — the two conditions that can send
 * this to the repair pass, bundled so the caller doesn't juggle them twice. */
async function runChecked(
  sparql: string,
  vocabulary: OntologyVocabulary,
): Promise<{ outcome: RunOutcome; unknown: string[] }> {
  const outcome = await run(sparql);
  const unknown =
    outcome.ok && outcome.result !== undefined
      ? unknownVocabulary(sparql, vocabulary)
      : [];
  return { outcome, unknown };
}

/**
 * One model call, with its tokens and its TOOL STEPS forwarded and its phase
 * announced first.
 *
 * The tools are the prompt's own (`tools:` frontmatter, checked at load against
 * the registry), turned into a `ToolSet` bound to this request's user. That is the
 * whole integration: the loop, the step budget and the failure when a model spends
 * it live in `streamComplete`.
 */
async function generateStreamed(
  sse: SseSender,
  phase: AskPhaseEvent,
  prompt: { meta: { tier: "high" | "fast" | "none"; tools: string[] }; text: string },
  principal: AgentPrincipal | null,
): Promise<string> {
  sse.send("phase", phase);
  const { text } = await streamComplete(
    prompt.meta.tier,
    prompt.text,
    (chunk) => {
      sse.send("token", chunk);
    },
    getPool(),
    {
      tools: modelTools({ principal, x: getPool() }, prompt.meta.tools),
      onTool: (activity) => {
        sse.send("tool", activity satisfies AskToolEvent);
      },
      surface: "ask",
      principal,
    },
  );
  return text;
}

async function answer(
  question: string,
  sse: SseSender,
  principal: AgentPrincipal | null,
): Promise<AskResponse> {
  // ponytail: two separate reads over the same kind/connector rows
  // (ontologyIndex formats them for the prompt, ontologyVocabulary sets
  // them up for the post-run check) rather than plumbing one shared fetch
  // through both call sites — simpler, and this route isn't hot enough for
  // the extra round trip to matter.
  const [index, vocabulary] = await Promise.all([ontologyIndex(), ontologyVocabulary()]);
  const generate = await renderPrompt("nl2sparql.generate", {
    question,
    ontology_index: index,
    prefixes: PROMPT_PREFIXES,
  });
  let sparql = withPrefixes(
    unfence(
      await generateStreamed(
        sse,
        { phase: "generating", attempt: 1 },
        generate,
        principal,
      ),
    ),
  );
  let repaired = false;

  sse.send("phase", { phase: "running", attempt: 1 } satisfies AskPhaseEvent);
  let { outcome, unknown } = await runChecked(sparql, vocabulary);

  if ((!outcome.ok && outcome.error !== undefined) || unknown.length > 0) {
    const error = outcome.error ?? unknownVocabularyError(unknown, vocabulary);
    const repair = await renderPrompt("nl2sparql.repair", {
      question,
      failed_query: sparql,
      error,
      prefixes: PROMPT_PREFIXES,
    });
    const fixed = unfence(
      await generateStreamed(sse, { phase: "repairing", attempt: 2 }, repair, principal),
    );
    repaired = true;
    if (fixed !== "CANNOT_REPAIR") {
      sparql = withPrefixes(fixed);
      sse.send("phase", { phase: "running", attempt: 2 } satisfies AskPhaseEvent);
      ({ outcome, unknown } = await runChecked(sparql, vocabulary));
    }
  }

  const body: AskResponse = { sparql, repaired };
  if (outcome.ok && outcome.result !== undefined) {
    body.result = outcome.result;
    if (isEmpty(outcome.result)) {
      body.note = emptyResultNote(sparql, unknown);
    }
  } else {
    body.note = `The generated query could not run: ${outcome.error ?? "unknown error"}`;
  }
  return body;
}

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

  // The §7 degraded state and its siblings used to be a 400 here. A stream is
  // already open by the time they surface, so they become a terminal `error`
  // event instead — `sseResponse` is what marks the "change a setting" family
  // `recoverable`, uniformly for every SSE route, ask included.
  // Resolved BEFORE the stream opens: the tools are bound to this human, and a
  // request that somehow reached here without one gets tools that refuse each
  // call in a sentence the model can read (registry.ts's `runTool`), not a
  // silently tool-less model pretending it looked something up.
  const principal = await sessionPrincipal(req);

  return sseResponse(async (sse) => {
    sse.send("result", await answer(parsed.data.question, sse, principal));
  });
});
