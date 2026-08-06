/**
 * The model half of Insights: a bounded evidence pack in, advisory cards out.
 *
 * Everything the model says is checked against the pack before it becomes a card.
 * A citation that names a ref the pack does not hold is a fabrication and takes its
 * whole card with it; a `change` naming an unknown IRI, connector or kind is dropped
 * and the advice survives without it. That check is deterministic on purpose: it is
 * the same shape as the `json_strings_in` gate the eval suites use, so a card that
 * reaches a person is one a person can follow back to a source.
 */
import { z } from "zod";

import { complete, isAiConfigError, unfenceJson } from "../ai/complete";
import { modelTools, type ToolCallRecord } from "../ai/tools";
import { getPool, type Executor } from "../db/pool";
import { jobPrincipal } from "../jobs/principal";
import { renderPrompt } from "../prompts";
import type { InsightCard, InsightCitation } from "../schemas/insights";
import { InsightCardKindSchema } from "../schemas/insights";
import type { NewChange } from "../schemas/proposals";
import { B } from "../store/triples";

import {
  gatherEvidence,
  renderEvidence,
  type EvidenceLine,
  type EvidencePack,
} from "./evidence";

const RawChangeSchema = z.union([
  z.object({
    subject: z.string().min(1),
    connector: z.string().min(1),
    object: z.string().min(1),
  }),
  z.object({
    entity: z.string().min(1),
    entityKind: z.string().min(1),
    tag: z.enum(["ADD", "MOD"]),
  }),
]);

const CardsSchema = z.object({
  cards: z.array(
    z.object({
      kind: InsightCardKindSchema,
      title: z.string().min(1),
      rationale: z.string().min(1),
      citations: z.array(z.string()),
      change: RawChangeSchema.nullish(),
    }),
  ),
});

type RawChange = z.infer<typeof RawChangeSchema>;

/** The card body, before the store gives it an id. */
export type DraftCard = Omit<InsightCard, "id">;

/**
 * Turns the model's `change` into a real `NewChange`, or `null` when any part of it
 * is not in the pack. Never guesses: an unresolvable change loses the change, not
 * the advice.
 */
export function resolveChange(
  pack: EvidencePack,
  raw: RawChange | null | undefined,
  note: string,
): NewChange | null {
  if (raw === null || raw === undefined) return null;
  if ("connector" in raw) {
    const subject = pack.entities.get(raw.subject);
    const object = pack.entities.get(raw.object);
    if (subject === undefined || object === undefined) return null;
    if (subject.kindId === null) return null;
    if (!pack.connectors.has(raw.connector)) return null;
    return {
      entity: subject.label,
      kind: subject.kindId,
      tag: "ADD",
      note,
      triples: [
        {
          op: "add",
          s: raw.subject,
          p: `${B}${raw.connector}`,
          o: { type: "iri", value: raw.object },
        },
      ],
    };
  }
  if (!pack.kinds.has(raw.entityKind)) return null;
  return { entity: raw.entity, kind: raw.entityKind, tag: raw.tag, note };
}

function citationsOf(
  byRef: Map<string, EvidenceLine>,
  refs: readonly string[],
): InsightCitation[] | null {
  const seen = new Map<string, InsightCitation>();
  for (const ref of refs) {
    const line = byRef.get(ref);
    if (line === undefined) return null;
    seen.set(ref, { source: line.source, ref, label: line.label });
  }
  return seen.size === 0 ? null : [...seen.values()];
}

/**
 * Widens the closed citation set beyond the precomputed pack: a page the model
 * fetched itself with `get_entity`/`get_wiki_page` this run is real, tool-verified
 * evidence, not a fabrication, even though `gatherEvidence` never put it in the pack.
 * Only the two single-object read tools count — `search`/`neighborhood` return many
 * candidates with no one obvious ref, so a citation against those stays unsupported
 * for now (ponytail: add them the day a real run needs to cite a search hit).
 * Anything else (a failed call, an unrecognised tool) contributes nothing: the
 * citation still has to resolve through the pack or one of these two, or the card
 * dies in `cardsFromAnswer`.
 */
function evidenceFromToolCall(call: ToolCallRecord): EvidenceLine | null {
  const value = call.value as Record<string, unknown> | null;
  if (call.name === "get_entity" && typeof call.args.iri === "string" && value) {
    const entity = value.entity as { name?: string } | undefined;
    return {
      source: "entity",
      ref: call.args.iri,
      label: entity?.name ?? call.args.iri,
      note: "fetched by the model this run",
    };
  }
  if (call.name === "get_wiki_page" && typeof call.args.path === "string" && value) {
    return {
      source: "wiki",
      ref: call.args.path,
      label: typeof value.title === "string" ? value.title : call.args.path,
      note: "fetched by the model this run",
    };
  }
  return null;
}

/** Parses one model answer against the pack, plus whatever the model verifiably
 * fetched itself this run (`toolCalls`). A citation still has to resolve to a real
 * line in one of the two sets — an unresolvable ref kills its whole card either way. */
export function cardsFromAnswer(
  pack: EvidencePack,
  raw: string,
  toolCalls: readonly ToolCallRecord[] = [],
): DraftCard[] {
  const parsed = CardsSchema.parse(JSON.parse(unfenceJson(raw)) as unknown);
  const byRef = new Map(
    [...pack.graph, ...pack.wiki, ...pack.documents, ...pack.claims].map((line) => [
      line.ref,
      line,
    ]),
  );
  for (const call of toolCalls) {
    const line = evidenceFromToolCall(call);
    if (line !== null && !byRef.has(line.ref)) byRef.set(line.ref, line);
  }
  return parsed.cards.flatMap((card) => {
    const citations = citationsOf(byRef, card.citations);
    if (citations === null) return [];
    return [
      {
        kind: card.kind,
        title: card.title,
        rationale: card.rationale,
        citations,
        change: resolveChange(pack, card.change, card.title),
      },
    ];
  });
}

const vocabulary = (pack: EvidencePack): string => {
  const connectors = [...pack.connectors]
    .map(([id, label]) => `${id} (${label})`)
    .join(", ");
  return `connectors: ${connectors}\nkinds: ${[...pack.kinds].join(", ")}`;
};

/**
 * `{ reason }` instead of a card array: the model layer refused or failed in a
 * way a person can act on (no key, wrong tier, timeout, empty output — see
 * isAiConfigError). `reason` is that error's own message, already written for
 * a person to read.
 */
export interface SuggestDegraded {
  reason: string;
}

/**
 * Gathers the evidence and asks the model for cards. Returns `{ reason }` (not an
 * empty array) when the model layer could not answer, the way `checkContradictions`
 * does: the caller records that run as "degraded" with the reason attached, which
 * is not the same as finding nothing.
 *
 * ALL FOUR SIGNAL BUNDLES STAY PRECOMPUTED, and none of them is a stale snapshot of
 * something the model could fetch instead. Each one is a DERIVED signal — an entity
 * no wiki page is about, a near-duplicate label pair, a declared kind with no
 * instances, a document change nobody accepted, an interview claim nobody confirmed
 * — and no read tool computes any of those. `get_entity` returns one entity, not
 * "the entities nothing links to". The pack is also the closed citation set
 * `cardsFromAnswer` checks against, so a bundle dropped in favour of a tool call
 * would not just be missing, it would make every card that cited it unciteable and
 * silently thrown away.
 *
 * The tools cover the opposite gap: the pack is one LINE per finding (a label and
 * why it surfaced). Depth — the description, the actual relations, the page body,
 * what a glossary term means — is exactly what the model needs before it can obey
 * rule 4 ("suggest nothing you cannot support"), and exactly what a lookup answers
 * better than a wider precomputed dump would.
 *
 * `requestedBy` is the run's requester name — `jobPrincipal` resolves it to the
 * same principal both the model's graph tools run as and the ai_call ledger row
 * (0032) attributes the call to, falling back to `weave-system` rather than an
 * unattributed row when the name no longer resolves.
 */
export async function suggestCards(
  x: Executor = getPool(),
  requestedBy: string | null = null,
): Promise<DraftCard[] | SuggestDegraded> {
  const pack = await gatherEvidence(x);
  const { meta, text } = await renderPrompt("insights.suggest", {
    vocabulary: vocabulary(pack),
    graph_signals: renderEvidence(pack.graph),
    wiki_signals: renderEvidence(pack.wiki),
    document_signals: renderEvidence(pack.documents),
    interview_signals: renderEvidence(pack.claims),
  });
  const principal = await jobPrincipal(requestedBy, x);
  const toolCalls: ToolCallRecord[] = [];
  let answer: string;
  try {
    answer = (
      await complete(meta.tier, text, x, {
        tools: modelTools({ principal, x }, meta.tools, (call) => toolCalls.push(call)),
        surface: "insights.suggest",
        principal,
      })
    ).text;
  } catch (e) {
    if (isAiConfigError(e)) return { reason: e.message };
    throw e;
  }
  return cardsFromAnswer(pack, answer, toolCalls);
}
