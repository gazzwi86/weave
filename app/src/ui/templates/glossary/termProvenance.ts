import type { Activity } from "@/lib/schemas/activity";
import type { Claim } from "@/lib/schemas/interviews";
import type { Term } from "@/lib/schemas/terms";

/**
 * The evidence a reviewer needs to sign a term off, pulled from where it actually
 * lives. Council review item 20: the drawer has a Confirm button, and the PROV-O
 * record — agent, time, and `prov:hadPlan`, the prompt the agent was given — sits
 * in the activity ledger on a different screen. Nothing joins them, so the
 * decision is made in one place and the evidence is in another.
 *
 * These are derivations over slices the BFF already serves. No schema or seed
 * change: a term row carries no `confidence` and no activity id of its own, which
 * is a real gap and is why `approximate` exists rather than a fabricated number.
 */
export interface TermProvenance {
  id: string;
  activity: string;
  agent: string;
  onBehalfOf?: string;
  when: string;
  /** prov:hadPlan — the prompt the agent followed. */
  plan?: string;
  /**
   * True when this is the batch run the term came out of rather than a record
   * naming it. Shown as such: a reviewer must not read a batch record as proof
   * about this specific term.
   */
  approximate: boolean;
}

/** `generated: ["term: Cold brew (unconfirmed)"]`, or `Term added: “86’d”`. */
function namesTerm(item: Activity, term: string): boolean {
  return (
    item.generated.some((g) => g === `term: ${term}` || g.startsWith(`term: ${term} `)) ||
    item.activity.includes(`“${term}”`)
  );
}

const BATCH_DRAFT = /terms? \(unconfirmed\)/;

function record(item: Activity, approximate: boolean): TermProvenance {
  return {
    id: item.id,
    activity: item.activity,
    agent: item.agent,
    onBehalfOf: item.onBehalfOf,
    when: item.when,
    plan: item.plan,
    approximate,
  };
}

export function provenanceFor(
  term: Term,
  items: readonly Activity[],
): TermProvenance | undefined {
  const exact = items.find((item) => namesTerm(item, term.term));
  if (exact !== undefined) return record(exact, false);
  // Only an unconfirmed term can honestly be attributed to a batch AI draft run;
  // a published one with no record was authored some other way, and says so.
  if (term.status !== "unconfirmed") return undefined;
  const batch = items.find(
    (item) => item.type === "ai" && item.generated.some((g) => BATCH_DRAFT.test(g)),
  );
  return batch === undefined ? undefined : record(batch, true);
}

/**
 * Confidence, where one exists. Interview claims carry a real score and name their
 * target as `"<term> (term) — …"`, so a term elicited in an interview has a number
 * a reviewer can weigh. Terms drafted any other way have none — the glossary slice
 * has no confidence field — and the drawer says so rather than inventing one.
 */
export function confidenceFor(
  termName: string,
  claims: readonly Claim[],
): number | undefined {
  return claims.find((claim) => claim.mutation?.label.startsWith(`${termName} (term)`))
    ?.confidence;
}
