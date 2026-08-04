/**
 * `compile_policy` → Cedar (axioms-and-reasoner.md §19.10, the §18 thin-slice
 * ruling on decision 10, §16.1's "Cedar and Rego are compile targets, not
 * competitors"). ONE axiom shape compiles: a `sh:hasValue` or `sh:minCount 1`
 * check with exactly one constraint component on its shape, as one
 * default-deny `forbid`. Every other shape — a second constraint component on
 * the same shape, a component this compiler does not name below, an axiom
 * that carries no SHACL shape, or an axiom that is not a `check` in the first
 * place — is REFUSED BY NAME, the same discipline the old `shacl/shapes.ts`
 * established for a constraint it could not read. The full mapping table
 * waits for a real consuming PDP: building it now is the over-reach §18
 * objected to.
 *
 * THE MISSING-ATTRIBUTE DISJUNCT IS LOAD-BEARING. Cedar skips a policy whose
 * `when` condition errors, and reading an absent record attribute errors — so
 * a naive `resource.classification != "restricted"` silently never fires on
 * an unclassified resource. SHACL's own `sh:hasValue` already means "at least
 * one value equal to X", so zero values is a violation too; dropping that half
 * on the floor is a compiler emitting a policy WEAKER than the axiom it
 * compiled, which is worse than no compiler because the compliance owner now
 * holds evidence that lies. Every compiling branch below carries the
 * `!(resource has <attr>)` disjunct; there is no branch that does not.
 *
 * PURE. Takes the axiom row, its policy-document provenance and the already-
 * parsed SHACL shapes for the graph (`parseShapes(loadPolicyStore(x))`,
 * §8.2) — no SQL, no model call, nothing async in this file. The MCP tool
 * (`tools/registry.ts`) is the only I/O around it.
 */
import type { CompiledShape } from "../shacl";
import type { Constraint } from "../shacl/constraints";

export interface Provenance {
  document: string;
  section: string;
  quote: string;
}

export interface CompiledPolicy {
  policy: string;
  provenance: Provenance;
}

export type CompileResult =
  { ok: true; compiled: CompiledPolicy } | { ok: false; refused: string };

/** The axiom fields this module reads — a subset of `reason/store.ts`'s
 *  `AxiomRow`, named locally so this file has no import on that module (a
 *  pure renderer has no reason to depend on the DB-shell type it is not
 *  otherwise coupled to). */
export interface CompilableAxiom {
  iri: string;
  kind: "check" | "derivation" | "vocabulary";
  label: string;
}

/** The short SHACL predicate name a refusal names, for every component this
 *  engine can parse (`shacl/constraints.ts`'s closed `Constraint` list) — the
 *  vocabulary term a compliance owner reading the refusal actually recognises,
 *  not the SPARQL-engine-internal `sh:PatternConstraintComponent` spelling. */
const SHORT_NAME: Record<Constraint["component"], string> = {
  "sh:MinCountConstraintComponent": "sh:minCount",
  "sh:MaxCountConstraintComponent": "sh:maxCount",
  "sh:HasValueConstraintComponent": "sh:hasValue",
  "sh:DatatypeConstraintComponent": "sh:datatype",
  "sh:PatternConstraintComponent": "sh:pattern",
  "sh:InConstraintComponent": "sh:in",
  "sh:RangeConstraintComponent": "sh:minInclusive/sh:maxInclusive",
  "sh:ClassConstraintComponent": "sh:class",
};

/** The Cedar resource attribute a SHACL path predicate names: the IRI's last
 *  path segment (`https://ont.bellbird.coffee/classification` →
 *  `classification`) — the same local name `shacl/render.ts`'s CURIE
 *  prefixes (`bellbird:classification`) expand from. */
function attributeName(predicate: string): string {
  const cut = Math.max(predicate.lastIndexOf("/"), predicate.lastIndexOf("#"));
  return cut === -1 ? predicate : predicate.slice(cut + 1);
}

type ClauseOutcome = { clause: string } | { refused: string };

/** The one Cedar `when` clause this engine emits, or a refusal naming the
 *  constraint it cannot. `sh:hasValue` and `sh:minCount 1` are the only
 *  compilable components — everything else in the closed `Constraint` list
 *  (§8.2's seven) is refused by name, and `sh:minCount` itself is refused for
 *  any count other than 1, because Cedar has no way to count values on a
 *  scalar record attribute. */
function valueClause(attr: string, c: Constraint): ClauseOutcome {
  if (c.component === "sh:HasValueConstraintComponent") {
    return { clause: `!(resource has ${attr}) || resource.${attr} != "${c.hasValue}"` };
  }
  if (c.component === "sh:MinCountConstraintComponent") {
    if (c.minCount !== 1) {
      return {
        refused: `Refused: sh:minCount only compiles to Cedar at 1, not ${String(c.minCount)}`,
      };
    }
    return { clause: `!(resource has ${attr})` };
  }
  return { refused: `Refused: ${SHORT_NAME[c.component]} does not compile to Cedar yet` };
}

/**
 * `axiom` + its document provenance + every `CompiledShape` in the axiom's
 * policy graph → one Cedar `forbid` policy, or a refusal naming the shape
 * this compiler cannot render. `shapes` is the whole parsed graph (not just
 * this axiom's shape) so the caller pays one `parseShapes` call regardless of
 * how many axioms it compiles in a request.
 */
export function compileAxiom(
  axiom: CompilableAxiom,
  provenance: Provenance,
  shapes: readonly CompiledShape[],
): CompileResult {
  if (axiom.kind !== "check") {
    return { ok: false, refused: `Refused: ${axiom.kind} axioms are not policies` };
  }
  const matches = shapes.filter((s) => s.id === axiom.iri);
  if (matches.length === 0) {
    return {
      ok: false,
      refused: `Refused: no SHACL shape found for axiom '${axiom.iri}'`,
    };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      refused:
        "Refused: this shape has more than one constraint component; compiling " +
        "one would silently drop the rest, the weakened-policy trap with extra steps",
    };
  }
  const shape = matches[0];
  const outcome = valueClause(attributeName(shape.path.predicate), shape.constraint);
  if ("refused" in outcome) return { ok: false, refused: outcome.refused };

  const policy = [
    `// Compiled by Weave from axiom ${axiom.label}. Do not edit; recompile.`,
    `// Document: ${provenance.document}, section ${provenance.section}`,
    `// Quote: "${provenance.quote}"`,
    `// Axiom: ${shape.message}`,
    `forbid (principal, action, resource)`,
    `when {`,
    `  resource.weaveKind == "${shape.targetKind}" &&`,
    `  (${outcome.clause})`,
    `};`,
  ].join("\n");

  return { ok: true, compiled: { policy, provenance } };
}
