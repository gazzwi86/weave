/**
 * seed/data/*.json -> triples, as plain { s, p, o } terms. Extracted from
 * scripts/seed.mjs (council 2026-07-30, O1) so the eval fixture generator and
 * the seeder derive the SAME graph — the fixture was a hand-maintained subset
 * and drifted by construction. This module is pure derivation: no database, no
 * side effects, importable from node scripts and the eval harness alike.
 */

// .think.md: Bellbird entities are `bellbird:<kind>/<slug>` under this prefix.
// `weave:` is the product's own vocabulary (docs/standards/semantic-web.md).
export const BELLBIRD = "https://ont.bellbird.coffee/";
export const WEAVE = "https://weave.io/ontology/";
export const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
export const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
export const SKOS = "http://www.w3.org/2004/02/skos/core#";
export const OWL = "http://www.w3.org/2002/07/owl#";
const XSD_STR = "http://www.w3.org/2001/XMLSchema#string";
const XSD_BOOL = "http://www.w3.org/2001/XMLSchema#boolean";
const XSD_DURATION = "http://www.w3.org/2001/XMLSchema#duration";

// Two concept schemes, because there are two vocabularies and they are not the same
// vocabulary: the meta-model's kinds (shipped by the product) and Bellbird's own
// business glossary (authored by the client). `skos:inScheme` is what tells them
// apart now that a kind is a `skos:Concept` too.
const META_SCHEME = `${WEAVE}MetaModelScheme`;
const GLOSSARY_SCHEME = `${BELLBIRD}BusinessGlossaryScheme`;

export const iri = (value) => ({ kind: "iri", value });
export const lit = (value) => ({ kind: "literal", value: String(value) });

/** `bellbird:constraint/pci-dss` -> an absolute IRI. Relative IRIs are not terms. */
export function expand(curie) {
  if (!curie.startsWith("bellbird:")) throw new Error(`not a bellbird CURIE: ${curie}`);
  return BELLBIRD + curie.slice("bellbird:".length);
}

/** Lowercase, punctuation-free, stable: "86'd" -> "86-d". */
export function slug(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** kind id -> its class IRI: `task` -> `weave:Task`. */
export const kindIri = (id) => `${WEAVE}${id[0].toUpperCase()}${id.slice(1)}`;

/**
 * Entities, relationships and the meta-model, as triples on the published graph.
 *
 * Connector predicates are `bellbird:<connector>` because that is what the product
 * already speaks: the saved SPARQL in prototype.html reads
 * `bellbird:constraint/pci-dss-compliance bellbird:influences ?x`.
 *
 * Canvas coordinates, hex colours and SVG marker config are NOT here — they are
 * rows in `presentation` (migrations/0007) built by seed.mjs's `presentationRows`.
 * They are facts about how one renderer draws the model, not about the business.
 */
export function graphTriples(graph) {
  return [
    ...classTriples(graph),
    ...kindTriples(graph.kinds, graph.strata),
    ...connectorTriples(graph),
    ...identityPropTriples(),
    ...nodeTriples(graph.nodes),
    ...edgeTriples(graph),
    ...operationPolicyTriples(graph.nodes),
    ...codeBindingTriples(graph.nodes),
  ];
}

/**
 * `weave:nodeId` (used by `nodeTriples` below) never had a property
 * declaration of its own — it was minted ad hoc. It is also the textbook
 * case for `owl:InverseFunctionalProperty`: every node's id is unique by
 * construction (the BFF's join key), so the id alone identifies the node,
 * the way an ISBN identifies a book. `owlrl:prp-ifp` is the rule that would
 * catch two nodes sharing one — it never does on clean seed data, which is
 * the point: the axiom is a real integrity constraint, not a demo prop.
 */
function identityPropTriples() {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  const p = iri(`${WEAVE}nodeId`);
  add(p, iri(`${RDF}type`), iri(`${OWL}DatatypeProperty`));
  add(p, iri(`${RDF}type`), iri(`${OWL}InverseFunctionalProperty`));
  add(p, iri(`${RDFS}label`), lit("Node id"));
  add(
    p,
    iri(`${RDFS}comment`),
    lit(
      "The BFF's stable id for this node — unique, so it identifies the node on its own.",
    ),
  );
  return triples;
}

/**
 * The abstract classes: the four strata plus whatever `graph.classes` adds.
 *
 * A stratum is a CLASS, not a legend heading. `.think.md` names the strata as the
 * meta-model's own grouping of the kinds, so `weave:GenericsElement` &c. are the
 * superclasses each kind sits under, and they are what the connectors' domains and
 * ranges are stated in terms of. Before this the stratum was a UI grouping with an
 * `rdfs:label` and nothing else, which is why no connector could say what it may
 * legally join.
 *
 * `weave:stratumId` carries the API's id (`generics`), the same way `weave:kindId`
 * does for a kind — the IRI itself is PascalCase because that is what
 * docs/standards/semantic-web.md's IRI table requires of a class.
 */
function classTriples(graph) {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  const declare = (name, label, comment, superClass) => {
    const s = iri(WEAVE + name);
    add(s, iri(`${RDF}type`), iri(`${OWL}Class`));
    add(s, iri(`${RDFS}label`), lit(label));
    add(s, iri(`${RDFS}comment`), lit(comment));
    if (superClass !== undefined)
      add(s, iri(`${RDFS}subClassOf`), iri(WEAVE + superClass));
    return s;
  };
  for (const [name, cls] of Object.entries(graph.classes)) {
    declare(name, cls.label, cls.description, cls.subClassOf);
  }
  for (const [id, stratum] of Object.entries(graph.strata)) {
    const s = declare(stratum.class, stratum.label, stratum.description, "Element");
    add(s, iri(`${WEAVE}stratumId`), lit(id));
  }
  for (const [scheme, label] of [
    [META_SCHEME, "Weave meta-model"],
    [GLOSSARY_SCHEME, "Bellbird business glossary"],
  ]) {
    add(iri(scheme), iri(`${RDF}type`), iri(`${SKOS}ConceptScheme`));
    add(iri(scheme), iri(`${RDFS}label`), lit(label));
  }
  return triples;
}

/**
 * A kind is a class AND its own glossary concept — ONE URI carrying both, which is
 * the punning pattern docs/standards/semantic-web.md blesses and which nothing in
 * this repository previously did. Its custom-property defs are datatype properties
 * whose domain it is.
 *
 * The kind's superclass is its stratum's class unless the kind names a narrower one
 * (`task` and `subprocess` sit under `weave:BehaviourElement`, which is what makes
 * `assignment`'s range tighter than "any trigger").
 */
function kindTriples(kinds, strata) {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  for (const [id, kind] of Object.entries(kinds)) {
    const stratumClass = strata[kind.stratum].class;
    const s = iri(kindIri(id));
    add(s, iri(`${RDF}type`), iri(`${OWL}Class`));
    add(s, iri(`${RDF}type`), iri(`${SKOS}Concept`));
    add(s, iri(`${RDFS}label`), lit(kind.label));
    add(s, iri(`${RDFS}comment`), lit(kind.description));
    add(s, iri(`${RDFS}subClassOf`), iri(WEAVE + (kind.superClass ?? stratumClass)));
    add(s, iri(`${SKOS}prefLabel`), lit(kind.label));
    add(s, iri(`${SKOS}definition`), lit(kind.description));
    add(s, iri(`${SKOS}inScheme`), iri(META_SCHEME));
    add(s, iri(`${WEAVE}kindId`), lit(id));
    add(s, iri(`${WEAVE}stratum`), iri(WEAVE + stratumClass));
    for (const prop of kind.properties ?? []) {
      const p = iri(BELLBIRD + prop.key);
      add(p, iri(`${RDF}type`), iri(`${OWL}DatatypeProperty`));
      add(p, iri(`${RDFS}label`), lit(prop.label));
      add(p, iri(`${RDFS}domain`), s);
      add(p, iri(`${RDFS}range`), iri(prop.kind === "boolean" ? XSD_BOOL : XSD_STR));
      add(p, iri(`${WEAVE}propertyKind`), lit(prop.kind));
      add(p, iri(`${WEAVE}required`), lit(prop.required));
      for (const option of prop.options ?? []) add(p, iri(`${WEAVE}option`), lit(option));
    }
  }
  return triples;
}

/**
 * The eight connectors as real object properties with a domain and a range, plus
 * the one inverse the model actually traverses.
 *
 * `rdfs:domain` with several objects is CONJUNCTION, not a choice — so each
 * connector states the single narrowest named class that covers every endpoint the
 * meta-model allows it. Where that is genuinely `weave:Element` (Relates-to,
 * Serving, Composed-of, Realizes join anything to anything) it says so rather than
 * pretending to a precision the grammar does not have. `weave:Element` is the
 * model's own root class, not `owl:Thing`.
 *
 * ponytail: named classes, not `owl:unionOf` list expressions. A union range would
 * be tighter for `owns` (a domain or an actor, nothing else), and it costs RDF-list
 * blank nodes whose labels have to stay stable across seeds for the load to remain
 * idempotent. Ceiling: four of the eight connectors have a looser range than the
 * prose in graph.json implies. Upgrade path when a reasoner needs the precision:
 * `owl:unionOf` with deterministic bnode labels, or SHACL `sh:or` on the edge.
 *
 * ONE inverse, because one exists: `ProcessOwnerShape` already validates through
 * `sh:inversePath bellbird:assignment`, so the model reasons over that direction
 * whether or not it is declared. The other seven have no inverse anybody uses and
 * minting names for them would be vocabulary nobody asked for. The inverse
 * deliberately carries NO `weave:connectorId`: that predicate is what puts a
 * property in the API's `connectors` map, and the map is a frozen contract.
 */
function connectorTriples(graph) {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  const property = (s, def) => {
    add(s, iri(`${RDF}type`), iri(`${OWL}ObjectProperty`));
    add(s, iri(`${RDFS}label`), lit(def.label));
    add(s, iri(`${RDFS}comment`), lit(def.description));
    add(s, iri(`${RDFS}domain`), iri(WEAVE + def.domain));
    add(s, iri(`${RDFS}range`), iri(WEAVE + def.range));
  };
  for (const [id, connector] of Object.entries(graph.connectors)) {
    const s = iri(BELLBIRD + id);
    property(s, connector);
    add(s, iri(`${WEAVE}connectorId`), lit(id));
    // The readability layer (P5, 2026-07-30): a deterministic plain-language
    // rendering of any claim using this connector — "{A} …verb… {B}". Claim
    // cards render through it so the person confirming reads the exact fact,
    // never an LLM paraphrase (src/lib/store/readability.ts).
    add(s, iri(`${WEAVE}sentenceTemplate`), lit(connector.template));
    // Council T6 (2026-08-06): the seed had no subPropertyOf, transitive or
    // symmetric axiom, so 6 of the 14 OWL RL builtins had no vocabulary to
    // fire on. Every flag below states something Bellbird would actually say:
    // an assignment IS a kind of association (`assignment` narrower than
    // `relates`); "structural part of" chains (a field inside a service that
    // is itself inside a POS is inside the POS); "associated with" is mutual.
    if (connector.subPropertyOf !== undefined) {
      add(s, iri(`${RDFS}subPropertyOf`), iri(BELLBIRD + connector.subPropertyOf));
    }
    if (connector.transitive === true) {
      add(s, iri(`${RDF}type`), iri(`${OWL}TransitiveProperty`));
    }
    if (connector.symmetric === true) {
      add(s, iri(`${RDF}type`), iri(`${OWL}SymmetricProperty`));
    }
  }
  // Two vocabularies for the same grouping, because Bellbird's own people use
  // two words for it: Ops says "domain", Finance's cost-centre report says
  // "business unit". `owl:equivalentClass` says so once, instead of forcing
  // one team's word onto the other's report.
  for (const eq of graph.equivalentClasses ?? []) {
    const a = iri(WEAVE + eq.a);
    const b = iri(BELLBIRD + eq.b);
    add(b, iri(`${RDF}type`), iri(`${OWL}Class`));
    add(b, iri(`${RDFS}label`), lit(eq.label));
    add(b, iri(`${RDFS}comment`), lit(eq.comment));
    add(a, iri(`${OWL}equivalentClass`), b);
  }
  // Properties the REASONER mints rather than a person asserting them. They
  // still need a label and a sentence template, or every derived fact reads as
  // "{A} —accountableFor→ {B}" instead of a sentence, and the Why panel's whole
  // claim to be readable falls over on its own output.
  for (const p of graph.derivedProperties ?? []) {
    const s = iri(BELLBIRD + p.id);
    add(s, iri(`${RDF}type`), iri(`${OWL}ObjectProperty`));
    add(s, iri(`${RDFS}label`), lit(p.label));
    add(s, iri(`${RDFS}comment`), lit(p.description));
    add(s, iri(`${WEAVE}sentenceTemplate`), lit(p.template));
  }
  // Disjointness, the one OWL axiom kind the Vocabulary tab could not show:
  // every seeded axiom was a subClassOf, which says what something IS and never
  // what it cannot be.
  //
  // One direction only. owl:disjointWith is symmetric in meaning, but cax-dw
  // matches a single stored triple against both type assertions, so the second
  // direction adds nothing to the reasoner and shows the reader the same
  // sentence twice.
  for (const pair of graph.disjoint ?? []) {
    add(iri(WEAVE + pair.a), iri(`${OWL}disjointWith`), iri(WEAVE + pair.b));
  }
  for (const [name, inverse] of Object.entries(graph.inverses)) {
    const s = iri(WEAVE + name);
    property(s, inverse);
    add(s, iri(`${OWL}inverseOf`), iri(BELLBIRD + inverse.of));
  }
  return triples;
}

function nodeTriples(nodes) {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  for (const node of nodes) {
    const s = iri(expand(node.iri));
    add(s, iri(`${RDF}type`), iri(kindIri(node.kind)));
    add(s, iri(`${RDFS}label`), lit(node.name));
    // The BFF's node id is the join key every other dataset uses (goals, glossary
    // terms, governance statements), so the graph has to carry it or those links
    // cannot be resolved from the graph alone.
    add(s, iri(`${WEAVE}nodeId`), lit(node.id));
    add(s, iri(`${WEAVE}status`), lit(node.status));
    add(s, iri(`${WEAVE}domain`), lit(node.domain));
    add(s, iri(`${WEAVE}updated`), lit(node.updated));
    add(s, iri(`${WEAVE}updatedBy`), lit(node.updatedBy));
    if (node.description !== undefined)
      add(s, iri(`${RDFS}comment`), lit(node.description));
    // Free-form labels, zero to many — one weave:tag triple per tag.
    for (const tag of node.tags ?? []) add(s, iri(`${WEAVE}tag`), lit(tag));
    for (const [key, value] of Object.entries(node.values ?? {})) {
      add(s, iri(BELLBIRD + key), lit(value));
    }
  }
  return triples;
}

function edgeTriples(graph) {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const edge of graph.edges) {
    const s = iri(expand(byId.get(edge.source).iri));
    const p = iri(BELLBIRD + edge.connector);
    const o = iri(expand(byId.get(edge.target).iri));
    add(s, p, o);
    if (edge.rationale === undefined) continue;
    // An edge's rationale is a fact ABOUT the edge, so it hangs off an RDF
    // reification with a deterministic IRI — a blank node would get a fresh label
    // on every seed and stop being the same term.
    const stmt = iri(`${BELLBIRD}edge/${edge.source}-${edge.connector}-${edge.target}`);
    add(stmt, iri(`${RDF}type`), iri(`${RDF}Statement`));
    add(stmt, iri(`${RDF}subject`), s);
    add(stmt, iri(`${RDF}predicate`), p);
    add(stmt, iri(`${RDF}object`), o);
    add(stmt, iri(`${WEAVE}rationale`), lit(edge.rationale));
  }

  return triples;
}

/**
 * Operation policy: five `weave:*` predicates (plan §19.4, Phase 2b) an agent
 * reads before it acts on a `weave:Task` — "may I run this unsupervised, who
 * do I escalate to, and in what window". Cross-workspace vocabulary, so it is
 * minted under `weave:`, not the customer's `bellbird:` namespace the per-kind
 * custom-property mechanism uses (namespace decision, plan §19.4).
 *
 * The five property definitions are emitted once, unconditionally; per-node
 * value triples are emitted only for a node carrying an `operationPolicy`
 * object in seed data — unset stays unset, this never invents a default.
 */
const OPERATION_POLICY_PROPS = [
  {
    key: "agentExecutable",
    label: "Agent executable",
    kind: "Datatype",
    range: XSD_BOOL,
  },
  { key: "humanOnly", label: "Human only", kind: "Datatype", range: XSD_BOOL },
  {
    key: "humanOnlyReason",
    label: "Human-only reason",
    kind: "Datatype",
    range: XSD_STR,
  },
  { key: "escalatesTo", label: "Escalates to", kind: "Object", range: null },
  {
    key: "escalationWindow",
    label: "Escalation window",
    kind: "Datatype",
    range: XSD_DURATION,
  },
];

function operationPolicyPropTriples(add) {
  for (const prop of OPERATION_POLICY_PROPS) {
    const p = iri(`${WEAVE}${prop.key}`);
    add(p, iri(`${RDF}type`), iri(`${OWL}${prop.kind}Property`));
    add(p, iri(`${RDFS}label`), lit(prop.label));
    add(p, iri(`${RDFS}domain`), iri(`${WEAVE}Task`));
    if (prop.range !== null) add(p, iri(`${RDFS}range`), iri(prop.range));
    // An escalation path only means something if it is unambiguous — a task
    // escalates to exactly one person. `owl:FunctionalProperty` is what lets
    // `owlrl:prp-fp` catch it if a task ever picks up a second one.
    if (prop.key === "escalatesTo") {
      add(p, iri(`${RDF}type`), iri(`${OWL}FunctionalProperty`));
    }
  }
}

function operationPolicyValueTriples(add, node, byId) {
  const op = node.operationPolicy;
  if (op === undefined) return;
  const s = iri(expand(node.iri));
  if (op.agentExecutable !== undefined) {
    add(s, iri(`${WEAVE}agentExecutable`), lit(op.agentExecutable));
  }
  if (op.humanOnly !== undefined) add(s, iri(`${WEAVE}humanOnly`), lit(op.humanOnly));
  if (op.reason !== undefined) add(s, iri(`${WEAVE}humanOnlyReason`), lit(op.reason));
  if (op.escalatesTo !== undefined) {
    add(s, iri(`${WEAVE}escalatesTo`), iri(expand(byId.get(op.escalatesTo).iri)));
  }
  if (op.escalationWindow !== undefined) {
    add(s, iri(`${WEAVE}escalationWindow`), lit(op.escalationWindow));
  }
}

function operationPolicyTriples(nodes) {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  operationPolicyPropTriples(add);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const node of nodes) operationPolicyValueTriples(add, node, byId);
  return triples;
}

/**
 * Code binding: three `weave:*` datatype properties on `artefact` (plan
 * §19.8, Phase 5) so a coding agent can get from a file path to the rules
 * that constrain it (`bind_code` -> `constraints_for`). Cross-workspace
 * vocabulary, minted under `weave:` for the same reason operation policy is:
 * this matters to every workspace, not one customer's per-kind properties.
 *
 * The three property definitions are emitted once, unconditionally; per-node
 * value triples are emitted only for a node carrying a `codeBinding` object
 * in seed data — unset stays unset, this never invents a default.
 */
const CODE_BINDING_PROPS = [
  { key: "repoUrl", label: "Repository URL" },
  { key: "path", label: "Path" },
  { key: "symbol", label: "Symbol" },
];

function codeBindingPropTriples(add) {
  const domain = iri(kindIri("artefact"));
  for (const prop of CODE_BINDING_PROPS) {
    const p = iri(`${WEAVE}${prop.key}`);
    add(p, iri(`${RDF}type`), iri(`${OWL}DatatypeProperty`));
    add(p, iri(`${RDFS}label`), lit(prop.label));
    add(p, iri(`${RDFS}domain`), domain);
    add(p, iri(`${RDFS}range`), iri(XSD_STR));
    add(p, iri(`${WEAVE}propertyKind`), lit("text"));
  }
}

function codeBindingValueTriples(add, node) {
  const cb = node.codeBinding;
  if (cb === undefined) return;
  const s = iri(expand(node.iri));
  if (cb.repoUrl !== undefined) add(s, iri(`${WEAVE}repoUrl`), lit(cb.repoUrl));
  if (cb.path !== undefined) add(s, iri(`${WEAVE}path`), lit(cb.path));
  if (cb.symbol !== undefined) add(s, iri(`${WEAVE}symbol`), lit(cb.symbol));
}

function codeBindingTriples(nodes) {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  codeBindingPropTriples(add);
  for (const node of nodes) codeBindingValueTriples(add, node);
  return triples;
}

/**
 * Glossary terms as SKOS concepts, linked to the entities they describe.
 *
 * `weave:describes` is a link between two URIs and stays one, which is NOT the
 * class/concept punning docs/standards/semantic-web.md blesses — and the standard
 * now says so explicitly. Punning is identity, and identity is one-to-one: here
 * "Cash-up" describes TWO entities (`sub-eod`, `cmp-square`) and "Crema" describes
 * none. A term and an individual cannot be the same resource when one term covers
 * two individuals. The punning the standard means is `kindTriples` above, where
 * `weave:Dataset` is simultaneously the OWL class and its glossary concept.
 */
export function termTriples(terms, nodeIriById) {
  const triples = [];
  const add = (s, p, o) => triples.push({ s, p, o });
  const concept = (name) => iri(`${BELLBIRD}term/${slug(name)}`);

  for (const term of terms) {
    const s = concept(term.term);
    add(s, iri(`${RDF}type`), iri(`${SKOS}Concept`));
    add(s, iri(`${SKOS}prefLabel`), lit(term.term));
    add(s, iri(`${SKOS}definition`), lit(term.definition));
    add(s, iri(`${SKOS}inScheme`), iri(GLOSSARY_SCHEME));
    add(s, iri(`${WEAVE}status`), lit(term.status));
    for (const alt of term.aka) add(s, iri(`${SKOS}altLabel`), lit(alt));
    if (term.broader !== "") add(s, iri(`${SKOS}broader`), concept(term.broader));
    for (const n of term.narrower) add(s, iri(`${SKOS}narrower`), concept(n));
    for (const r of term.related) add(s, iri(`${SKOS}related`), concept(r));
    for (const entity of term.entities) {
      add(s, iri(`${WEAVE}describes`), iri(nodeIriById.get(entity)));
    }
  }
  return triples;
}
