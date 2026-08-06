/**
 * Proof trees, reconstructed rather than stored (axioms-and-reasoner.md
 * §7.4). `derived_fact.premises` is the SELECT binding row that fired the
 * rule; the rule body is static in the policy store (or built into
 * `owlrl.ts`). Together they reconstruct the instantiated antecedent
 * without ever persisting it: instantiate the body's BGP with `premises`,
 * then for each antecedent triple look for a `derived_fact` row with the
 * same conclusion identity — found means recurse, not found means an
 * ASSERTED LEAF. A fact derived at iteration n only has premises from
 * iterations below n, so the tree is finite and acyclic by construction;
 * no cycle check needed.
 *
 * Pure, no DB, no UI: the Why? panel and the sentence-template table are
 * Phase 4 and must not appear here.
 */
import { OWL_RL_RULES } from "./owlrl";
import { parseTemplate, RuleParseError, type Rule, type TemplateTerm } from "./rules";
import type { DerivedFactRow, Premises, PremiseTerm } from "./store";

export interface ProofNode {
  fact: { s: string; p: string; o: PremiseTerm };
  axiomIri: string | null; // null = asserted leaf
  // T5 (council-remediation.md): true when this node's rule has a body today
  // that hashes differently from what fired the fact — an edited rule is
  // re-narrating a conclusion it did not, in that form, actually reach.
  // Always false for an asserted leaf (axiomIri null: nothing fired) and for
  // a row with no snapshot to compare (derived before this flag existed) —
  // "no evidence of drift" is the honest default, never a guess.
  staleRule: boolean;
  children: ProofNode[];
}

// Builtins never appear in the `rules` map callers pass in (only stored
// axioms are loaded via `loadRules`), so their current hash has to come from
// the fixed table directly — the same one `compileRule` hashed OWL_RL_RULES'
// SPARQL text against, computed once at module load (pure, no DB).
const BUILTIN_BODY_HASH = new Map(OWL_RL_RULES.map((r) => [r.iri, r.bodyHash]));

/** Whether `row`'s rule has changed since it fired — every `row` here is an
 *  actual derived_fact, so it always names an axiom (unlike an asserted
 *  leaf's `ProofNode`, which has none). A null snapshot (pre-T5 row) reports
 *  "not proven stale", not a guess; a vanished, non-builtin axiom DOES answer
 *  "changed": a rule that no longer compiles/exists is not the rule that
 *  fired. */
function staleRuleOf(row: DerivedFactRow, rules: ReadonlyMap<string, Rule>): boolean {
  if (row.bodyHash === null) return false;
  const current =
    rules.get(row.axiomIri)?.bodyHash ?? BUILTIN_BODY_HASH.get(row.axiomIri);
  return current === undefined || current !== row.bodyHash;
}

function oKindOf(t: PremiseTerm): string {
  if (t.type === "iri") return "NamedNode";
  if (t.type === "bnode") return "BlankNode";
  return "Literal";
}

function resolveTerm(t: TemplateTerm, premises: Premises): PremiseTerm {
  if (t.kind === "var") {
    if (!Object.hasOwn(premises, t.name)) {
      throw new Error(
        `unbound premise variable '?${t.name}': the fired row should have bound it`,
      );
    }
    return premises[t.name];
  }
  if (t.kind === "iri") return { type: "iri", value: t.value };
  return { type: "literal", value: t.value, datatype: t.datatype, lang: t.lang };
}

function conclusionOf(row: DerivedFactRow): { s: string; p: string; o: PremiseTerm } {
  const o: PremiseTerm =
    row.oKind === "Literal"
      ? {
          type: "literal",
          value: row.o,
          datatype: row.oDatatype === "" ? undefined : row.oDatatype,
          lang: row.oLang === "" ? undefined : row.oLang,
        }
      : { type: row.oKind === "BlankNode" ? "bnode" : "iri", value: row.o };
  return { s: row.s, p: row.p, o };
}

/** Finds the `derived_fact` row (if any) matching an instantiated
 *  antecedent triple's full conclusion identity — mirrors `store.ts`'s
 *  `factKey` matching, minus the axiom, since an antecedent can have been
 *  derived by a different rule than the one that used it. */
function findDerivation(
  s: string,
  p: string,
  o: PremiseTerm,
  facts: readonly DerivedFactRow[],
): DerivedFactRow | undefined {
  const oKind = oKindOf(o);
  const oDatatype = o.type === "literal" ? (o.datatype ?? "") : "";
  const oLang = o.type === "literal" ? (o.lang ?? "") : "";
  return facts.find(
    (f) =>
      f.s === s &&
      f.p === p &&
      f.o === o.value &&
      f.oKind === oKind &&
      f.oDatatype === oDatatype &&
      f.oLang === oLang,
  );
}

/** A leaf built directly from one premise binding, for the rules whose body
 *  `parseTemplate` cannot parse (a FILTER, e.g. `prp-fp`/`prp-ifp`) — there
 *  is no instantiated antecedent TRIPLE to look up, only the raw bindings.
 *  ponytail: `?var`/`urn:weave:reason:premise` is a placeholder shape, not a
 *  real triple; the two FILTER-bodied rules never reach this in practice
 *  (they conclude inert `owl:sameAs` flags nothing recurses into), so
 *  nothing beyond "does not crash and says partial" is worth building until
 *  a proof is actually requested for one.
 */
function premiseLeaves(premises: Premises): ProofNode[] {
  return Object.entries(premises).map(([name, term]) => ({
    fact: { s: `?${name}`, p: "urn:weave:reason:premise", o: term },
    axiomIri: null,
    staleRule: false,
    children: [],
  }));
}

function buildNode(
  row: DerivedFactRow,
  facts: readonly DerivedFactRow[],
  rules: ReadonlyMap<string, Rule>,
): ProofNode & { partial?: boolean } {
  const fact = conclusionOf(row);
  const staleRule = staleRuleOf(row, rules);
  const rule = rules.get(row.axiomIri);
  if (rule === undefined) {
    return { fact, axiomIri: row.axiomIri, staleRule, children: [] };
  }

  let antecedents;
  try {
    antecedents = parseTemplate(rule.parts.body, rule.parts.prologue);
  } catch (e) {
    if (e instanceof RuleParseError) {
      return {
        fact,
        axiomIri: row.axiomIri,
        staleRule,
        children: premiseLeaves(row.premises),
        partial: true,
      };
    }
    throw e;
  }

  const children: ProofNode[] = [];
  let partial = false;
  for (const pattern of antecedents) {
    const s = resolveTerm(pattern.s, row.premises);
    const p = resolveTerm(pattern.p, row.premises);
    const o = resolveTerm(pattern.o, row.premises);
    const found = findDerivation(s.value, p.value, o, facts);
    if (found === undefined) {
      children.push({
        fact: { s: s.value, p: p.value, o },
        axiomIri: null,
        staleRule: false,
        children: [],
      });
      continue;
    }
    const child = buildNode(found, facts, rules);
    if (child.partial === true) partial = true;
    children.push(child);
  }
  return partial
    ? { fact, axiomIri: row.axiomIri, staleRule, children, partial: true }
    : { fact, axiomIri: row.axiomIri, staleRule, children };
}

/** The proof tree for one derived fact, rooted at `target`. */
export function proofTree(
  target: DerivedFactRow,
  facts: readonly DerivedFactRow[],
  rules: ReadonlyMap<string, Rule>,
): ProofNode & { partial?: boolean } {
  return buildNode(target, facts, rules);
}
