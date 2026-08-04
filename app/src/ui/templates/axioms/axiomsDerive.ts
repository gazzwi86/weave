import type { ConstraintType, Rule } from "@/lib/schemas/governance";
import type { ExploreGraphResponse, KindId } from "@/lib/schemas/graph";

/**
 * Derivations for the Rules page (UI word "Rules" — code word stays `axiom`,
 * see AxiomsTemplate.tsx's header comment for why). Tab pipeline, humanised
 * kind pickers, entity lookups and the SHACL preview. Shared by the route
 * container, the template and its stories.
 *
 * Moved from governance/governanceDerive.ts when Governance was deleted
 * (Phase 3a, .claude/plans/axioms-and-reasoner.md §19.5). `docStats` and
 * `wikiPathForDoc` went to ui/templates/ingest/documentsDerive.ts instead —
 * they describe the Documents tab, which landed on Import, not here.
 */

/** The five Rules tabs, in pipeline order — a rule starts life as a
 *  Statement, compiles to a Check, and (Phase 3b/4) fires Derivations against
 *  a Vocabulary the Questions tab tests. */
export type AxTab = "statements" | "checks" | "derivations" | "vocabulary" | "questions";

export const AXIOM_TABS: readonly { id: AxTab; label: string }[] = [
  { id: "statements", label: "Statements" },
  { id: "checks", label: "Checks" },
  { id: "derivations", label: "Derivations" },
  { id: "vocabulary", label: "Vocabulary" },
  { id: "questions", label: "Questions" },
];

/** `?tab=` query param → the tab it names; an unknown or absent value falls
 *  back to Statements. */
export function tabFromParam(raw: string | null): AxTab {
  return AXIOM_TABS.find((t) => t.id === raw)?.id ?? "statements";
}

/** Re-exported for existing consumers — the schema now owns the alias. */
export type { GovDocument } from "@/lib/schemas/governance";

/** "Task — a single unit of work in a flow, done by an actor or component". */
export function humaniseKind(label: string, description: string): string {
  // Cut the "— e.g. …" tail and keep the first sentence, index-based (the
  // sonar super-linear-regex rule bans the regex version).
  const egIdx = description.toLowerCase().indexOf("e.g.");
  let first = egIdx >= 0 ? description.slice(0, egIdx) : description;
  const dotIdx = first.indexOf(". ");
  if (dotIdx >= 0) first = first.slice(0, dotIdx);
  first = first.replaceAll("&rsquo;", "’").trimEnd();
  while (
    first.endsWith("—") ||
    first.endsWith("–") ||
    first.endsWith("-") ||
    first.endsWith(".")
  )
    first = first.slice(0, -1).trimEnd();
  return `${label} — ${first.charAt(0).toLowerCase()}${first.slice(1)}`;
}

/** bellbird IRI class for a kind label — "Roastery machine" → "bellbird:Roasterymachine". */
export function kindIri(label: string): string {
  return `bellbird:${label.replace(/[^A-Za-z]/g, "")}`;
}

export interface KindOption {
  id: KindId;
  label: string;
  /** Humanised option text — plain label first, description after. */
  text: string;
  iri: string;
}

export interface KindOptionGroup {
  stratum: string;
  kinds: readonly KindOption[];
}

type GraphMeta = Pick<ExploreGraphResponse, "strata" | "kinds">;

/** Stratum-grouped humanised kind options (the rule drawer's target picker). */
export function kindOptionGroups(graph: GraphMeta): KindOptionGroup[] {
  return Object.entries(graph.strata).map(([stratumId, stratum]) => ({
    stratum: stratum.label,
    kinds: Object.entries(graph.kinds)
      .filter(([, kind]) => kind.stratum === stratumId)
      .map(([id, kind]) => ({
        id: id as KindId,
        label: kind.label,
        text: humaniseKind(kind.label, kind.description),
        iri: kindIri(kind.label),
      })),
  }));
}

/** Kind id → canvas hue, for rule target chips. */
export function kindColors(graph: GraphMeta): Partial<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(graph.kinds).map(([id, kind]) => [id, kind.color]),
  );
}

export interface EntityRef {
  label: string;
  color?: string;
}

/** Node id → display name + kind hue, for `{{ent:…}}` chips in statement/doc chips. */
export function entityLookup(
  graph: Pick<ExploreGraphResponse, "kinds" | "nodes">,
): Partial<Record<string, EntityRef>> {
  return Object.fromEntries(
    graph.nodes.map((node) => [
      node.id,
      { label: node.name, color: graph.kinds[node.kind].color },
    ]),
  );
}

export interface RuleHealth {
  id: string;
  /** Passing percentage of in-scope targets. */
  pct: number;
  failing: number;
  tone: "ok" | "warn" | "bad";
}

/** Health-strip rows — pass rate per shape, derived from its ValidationReport. */
export function ruleHealth(rules: readonly Rule[]): RuleHealth[] {
  return rules.map((rule) => {
    let tone: RuleHealth["tone"] = "ok";
    if (rule.fails.length > 0) tone = rule.severity === "violation" ? "bad" : "warn";
    return {
      id: rule.id,
      pct: Math.round(((rule.targets - rule.fails.length) / rule.targets) * 100),
      failing: rule.fails.length,
      tone,
    };
  });
}

/** Re-exported for existing consumers — the schema now owns the list. */
export type { ConstraintType } from "@/lib/schemas/governance";

export const CONSTRAINT_LABELS: Readonly<Record<ConstraintType, string>> = {
  required: "required (sh:minCount 1)",
  minmax: "min–max count",
  datatype: "datatype",
  pattern: "pattern (regex)",
  enum: "one of a list (sh:in)",
  range: "value range",
  sparql: "custom SPARQL",
};

const CONSTRAINT_BODY: Readonly<Record<ConstraintType, string>> = {
  required: "sh:minCount 1 ;",
  minmax: "sh:minCount 1 ;\n    sh:maxCount 3 ;",
  datatype: "sh:datatype xsd:string ;",
  pattern: 'sh:pattern "^[A-Z]{2,4}-\\d+$" ;',
  enum: 'sh:in ( "public" "internal" "restricted" ) ;',
  range: "sh:minInclusive 0 ;\n    sh:maxInclusive 100 ;",
  sparql: 'sh:sparql [ sh:select """SELECT $this WHERE { … }""" ] ;',
};

export interface RuleForm {
  name: string;
  targetKindId: KindId;
  targetLabel: string;
  path: string;
  constraintType: ConstraintType;
  severity: "Violation" | "Warning" | "Info";
  message: string;
}

/**
 * `sh:path` as the preview prints it. Seeded rules carry a bare local name
 * (`classification`); an AI draft carries the whole CURIE, because the prefix is
 * what the SHACL compiler checks before the draft reaches the drawer.
 */
export function pathCurie(path: string): string {
  if (path === "") return "bellbird:property";
  return path.includes(":") ? path : `bellbird:${path}`;
}

/** Live SHACL preview — the generated shape, verbatim from the form. */
export function shaclPreview(form: RuleForm): string {
  return `bellbird:${form.name === "" ? "NewShape" : form.name} a sh:NodeShape ;
  sh:targetClass ${kindIri(form.targetLabel)} ;
  sh:property [
    sh:path ${pathCurie(form.path)} ;
    ${CONSTRAINT_BODY[form.constraintType]}
    sh:severity sh:${form.severity} ;
    sh:message "${(form.message === "" ? "…" : form.message).replaceAll('"', '\\"')}" ;
  ] .`;
}
