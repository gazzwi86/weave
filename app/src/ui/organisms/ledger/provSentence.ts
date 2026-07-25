/**
 * PROV-O sentence rendering — a direct port of the mock's `provSlug` /
 * `provSentence` (refit-mock.html, "Audit: PROV-O provenance data").
 */
export interface LedgerEntry {
  id: string;
  activity: string;
  /** Filter type: publish | merge | edit | ai | ingest | reasoning | interview | term | member. */
  type: string;
  agent: string;
  /** prov:actedOnBehalfOf — the human a software agent acted for. */
  onBehalfOf?: string;
  when: string;
  /** ISO date, used for the date filter. */
  date: string;
  used: readonly string[];
  generated: readonly string[];
  /** prov:hadPlan — the prompt the agent followed. */
  plan?: string;
  /** prov:wasRevisionOf on the first generated entity. */
  revisionOf?: string;
}

export const provSlug = (t: string): string =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

export function provSentence(e: LedgerEntry): string {
  let out = `weave:${provSlug(e.activity)} a prov:Activity ;\n  prov:wasAssociatedWith weave:${provSlug(e.agent)}`;
  if (e.onBehalfOf !== undefined)
    out += ` ;\n  prov:qualifiedAssociation [ prov:agent weave:${provSlug(e.agent)} ;\n    prov:actedOnBehalfOf weave:${provSlug(e.onBehalfOf)} ]`;
  for (const u of e.used) out += ` ;\n  prov:used weave:${provSlug(u)}`;
  for (const g of e.generated) out += ` ;\n  prov:generated weave:${provSlug(g)}`;
  if (e.plan !== undefined)
    out += ` ;\n  prov:hadPlan weave:plan-${provSlug(e.activity).slice(0, 16)}`;
  out += ` ;\n  prov:endedAtTime "${e.date}"^^xsd:date .`;
  if (e.revisionOf !== undefined && e.generated.length > 0)
    out += `\nweave:${provSlug(e.generated[0])} prov:wasRevisionOf weave:${e.revisionOf} .`;
  return out;
}
