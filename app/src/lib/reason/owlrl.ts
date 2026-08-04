/**
 * The fixed OWL 2 RL rule table (axioms-and-reasoner.md §7.1). 13 named
 * CONSTRUCT constants: always loaded, never parsed from user data, never
 * user-editable, monotone by construction, unit-tested against W3C cases
 * (`w3c-rl.test.ts`) and cross-checked against a real reasoner
 * (`eye.differential.test.ts`).
 *
 * `scm-sco`/`scm-spo` are written as two-hop BGPs, not `rdfs:subClassOf*`:
 * the fixed-point loop (`fixpoint.ts`) computes the same transitive closure
 * over iterations, the rule spends no path op against `QUERY_LIMITS`, and a
 * pure-BGP body keeps it inside the EYE differential (property paths have no
 * clean N3 translation).
 *
 * `prp-fp`/`prp-ifp` conclude `owl:sameAs` triples. Since `eq-*` (the rules
 * that would actually USE `owl:sameAs` — rewriting every triple mentioning
 * either individual) is deliberately excluded below, those conclusions are
 * INERT FLAGS for the UI ("these two individuals must be the same thing"),
 * not equality semantics. Nothing in this codebase merges nodes on them.
 */
import { compileRule, type Rule } from "./rules";

const PREFIXES = `PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX owl:  <http://www.w3.org/2002/07/owl#>
`;

function owlRule(name: string, sparql: string): Rule {
  return compileRule(`owlrl:${name}`, `OWL 2 RL ${name}`, PREFIXES + sparql);
}

export const OWL_RL_RULES: readonly Rule[] = [
  owlRule(
    "scm-sco",
    `CONSTRUCT { ?c1 rdfs:subClassOf ?c3 }
     WHERE { ?c1 rdfs:subClassOf ?c2 . ?c2 rdfs:subClassOf ?c3 . }`,
  ),
  owlRule(
    "scm-spo",
    `CONSTRUCT { ?p1 rdfs:subPropertyOf ?p3 }
     WHERE { ?p1 rdfs:subPropertyOf ?p2 . ?p2 rdfs:subPropertyOf ?p3 . }`,
  ),
  owlRule(
    "cax-sco",
    `CONSTRUCT { ?x a ?c2 } WHERE { ?c1 rdfs:subClassOf ?c2 . ?x a ?c1 . }`,
  ),
  owlRule(
    "cax-eqc1",
    `CONSTRUCT { ?x a ?c2 } WHERE { ?c1 owl:equivalentClass ?c2 . ?x a ?c1 . }`,
  ),
  owlRule(
    "cax-eqc2",
    `CONSTRUCT { ?x a ?c1 } WHERE { ?c1 owl:equivalentClass ?c2 . ?x a ?c2 . }`,
  ),
  owlRule("prp-dom", `CONSTRUCT { ?x a ?c } WHERE { ?p rdfs:domain ?c . ?x ?p ?y . }`),
  owlRule("prp-rng", `CONSTRUCT { ?y a ?c } WHERE { ?p rdfs:range ?c . ?x ?p ?y . }`),
  owlRule(
    "prp-spo1",
    `CONSTRUCT { ?x ?p2 ?y } WHERE { ?p1 rdfs:subPropertyOf ?p2 . ?x ?p1 ?y . }`,
  ),
  owlRule(
    "prp-inv1",
    `CONSTRUCT { ?y ?p2 ?x } WHERE { ?p1 owl:inverseOf ?p2 . ?x ?p1 ?y . }`,
  ),
  owlRule(
    "prp-inv2",
    `CONSTRUCT { ?y ?p1 ?x } WHERE { ?p1 owl:inverseOf ?p2 . ?x ?p2 ?y . }`,
  ),
  owlRule(
    "prp-trp",
    `CONSTRUCT { ?x ?p ?z }
     WHERE { ?p a owl:TransitiveProperty . ?x ?p ?y . ?y ?p ?z . }`,
  ),
  owlRule(
    "prp-symp",
    `CONSTRUCT { ?y ?p ?x } WHERE { ?p a owl:SymmetricProperty . ?x ?p ?y . }`,
  ),
  owlRule(
    "prp-fp",
    `CONSTRUCT { ?y1 owl:sameAs ?y2 }
     WHERE { ?p a owl:FunctionalProperty . ?x ?p ?y1 . ?x ?p ?y2 .
             FILTER (?y1 != ?y2) }`,
  ),
  owlRule(
    "prp-ifp",
    `CONSTRUCT { ?x1 owl:sameAs ?x2 }
     WHERE { ?p a owl:InverseFunctionalProperty . ?x1 ?p ?y . ?x2 ?p ?y .
             FILTER (?x1 != ?x2) }`,
  ),
];

/** Families deliberately not implemented, with the reason, so the coverage
 *  claim stays bounded and honest. */
export const EXCLUDED_RL_FAMILIES = [
  { family: "eq-*", reason: "quadratic owl:sameAs blowup" },
  { family: "cls-* beyond cax-*", reason: "restriction classes not modelled" },
  { family: "dt-*", reason: "datatype reasoning out of scope" },
] as const;
