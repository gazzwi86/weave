import type { PremiseTerm } from "@/lib/reason/store";
import type {
  DerivationRunDetailView,
  DerivationRunFactView,
  DerivationRunRow,
} from "@/lib/schemas/reason";

/**
 * derivationsDerive — pure derivations for the Rules → Derivations tab
 * (Phase 3b task 2, .claude/plans/axioms-and-reasoner.md §19.6). Review is BY
 * RULE, not by fact (Part I §3 decision 3): one card per axiom, its facts
 * grouped underneath, "fires on N facts across M entities" as the headline.
 *
 * DEVIATES from the guide's literal `deriveCards(run: DerivationRunDetail)`:
 * the run-detail route (this worktree's other change) already joins in the
 * per-fact `sentence` (readability.ts's `renderClaimSentence`) and a
 * per-axiom monotonicity verdict (monotonic.ts's `assertMonotonic`, re-run
 * server-side for display — decision 3's card "also carries the
 * monotonicity verdict, because a rule that only adds facts is the reason
 * the reasoner terminates at all"), so `run` here is that enriched
 * `DerivationRunDetailView`, not the raw DB row shape — the same
 * do-the-join-once reasoning `checksDerive.ts` used for its own deviation.
 * A card's `label` is not carried by any fact row (the `axiom` table join
 * is Phase 5's authoring surface, out of scope here), so it is a plain
 * formatting of the axiom iri's local name — good enough to tell cards
 * apart, not a claim about the seeded label.
 */

export type FactStatus = DerivationRunFactView["status"];

export interface DerivedFactView {
  seq: number;
  s: string;
  p: string;
  o: PremiseTerm;
  sentence: string;
  iteration: number;
  status: FactStatus;
}

export interface DerivationCard {
  axiomIri: string;
  label: string;
  factCount: number;
  entityCount: number;
  facts: readonly DerivedFactView[];
  /** monotonic.ts's `assertMonotonic`, re-run over the rule's stored body —
   *  §7.2's "why it terminates": a derivation rule may only add facts. */
  monotonic: boolean;
  monotonicDetail: string | null;
}

/** `NamedNode`/`BlankNode`/`Literal` (oxigraph's own kind strings, as
 *  `derived_fact.o_kind` stores them) back into the wire `PremiseTerm`
 *  union — the inverse of `reason/store.ts`'s `termToPremise`, over the
 *  flattened row columns the API sends instead of a live oxigraph `Term`. */
export function factObjectTerm(
  fact: Pick<DerivationRunFactView, "o" | "oKind" | "oDatatype" | "oLang">,
): PremiseTerm {
  if (fact.oKind === "Literal") {
    return {
      type: "literal",
      value: fact.o,
      datatype: fact.oDatatype === "" ? undefined : fact.oDatatype,
      lang: fact.oLang === "" ? undefined : fact.oLang,
    };
  }
  if (fact.oKind === "BlankNode") return { type: "bnode", value: fact.o };
  return { type: "iri", value: fact.o };
}

/** Local name of an iri (last `/`, `#` or `:` segment), spaced out at
 *  kebab/camel boundaries — "owned-governed" / "ownedGoverned" both read as
 *  "owned governed". Formatting only; not the seeded `axiom.label`. */
function humanizeAxiomIri(iri: string): string {
  const cut = Math.max(iri.lastIndexOf("/"), iri.lastIndexOf("#"), iri.lastIndexOf(":"));
  const local = cut === -1 ? iri : iri.slice(cut + 1);
  return local
    .replace(/[-_]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim();
}

/** One card per axiom over the run's facts: decision 3, review by rule. */
export function deriveCards(run: DerivationRunDetailView): DerivationCard[] {
  const order: string[] = [];
  const byAxiom = new Map<string, DerivationRunFactView[]>();
  for (const fact of run.facts) {
    const group = byAxiom.get(fact.axiomIri);
    if (group) group.push(fact);
    else {
      order.push(fact.axiomIri);
      byAxiom.set(fact.axiomIri, [fact]);
    }
  }
  return order.map((axiomIri) => {
    const rows = byAxiom.get(axiomIri) ?? [];
    const active = rows.filter((f) => f.status !== "excluded");
    return {
      axiomIri,
      label: humanizeAxiomIri(axiomIri),
      factCount: active.length,
      entityCount: new Set(active.map((f) => f.s)).size,
      monotonic: rows[0]?.monotonic ?? false,
      monotonicDetail: rows[0]?.monotonicDetail ?? null,
      facts: rows.map((f) => ({
        seq: f.seq,
        s: f.s,
        p: f.p,
        o: factObjectTerm(f),
        sentence: f.sentence,
        iteration: f.iteration,
        status: f.status,
      })),
    };
  });
}

/** "fires on 43 facts across 12 entities" — decision 3's card headline,
 *  verbatim shape. */
export function cardHeadline(card: DerivationCard): string {
  const fact = card.factCount === 1 ? "fact" : "facts";
  const entity = card.entityCount === 1 ? "entity" : "entities";
  return `fires on ${String(card.factCount)} ${fact} across ${String(card.entityCount)} ${entity}`;
}

/** Local exclude ticks are UI state this phase; persistence is Phase 4.
 *  `ticked` is the set of fact `seq` the reviewer has unchecked this
 *  session — already-persisted exceptions (`status === "excluded"`) are
 *  filtered out regardless of the tick set. */
export function pendingAfterTicks(
  card: DerivationCard,
  ticked: ReadonlySet<number>,
): DerivedFactView[] {
  return card.facts.filter((f) => f.status !== "excluded" && !ticked.has(f.seq));
}

/** The run picker's default: the most recent 'done' run, since a
 *  capped/degraded/failed run's facts are partial or untrustworthy to
 *  review (mirrors `reason/store.ts`'s `latestDerivations`) — falling back
 *  to the single most recent run of any status so the picker never opens
 *  empty when nothing has finished cleanly yet. */
export function latestRun(runs: readonly DerivationRunRow[]): DerivationRunRow | null {
  return runs.find((r) => r.status === "done") ?? runs.at(0) ?? null;
}

// Small lookups pulled out to module scope (not the component body) so the
// component's own branch count — and lint's complexity ceiling on it — only
// reflects the component's own control flow, not these one-line defaults.
export function resolveActiveId(
  selectedId: string | null,
  runs: readonly DerivationRunRow[],
): string | null {
  return selectedId ?? latestRun(runs)?.id ?? null;
}

export function ticksFor(
  ticked: Readonly<Record<string, ReadonlySet<number>>>,
  axiomIri: string,
): ReadonlySet<number> {
  return ticked[axiomIri] ?? new Set();
}

export function isExpanded(
  expanded: Readonly<Record<string, boolean>>,
  axiomIri: string,
): boolean {
  return expanded[axiomIri] ?? false;
}
