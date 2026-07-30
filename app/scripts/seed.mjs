/**
 * Load app/src/data/*.json into Postgres.
 *
 *   DATABASE_URL=postgres://... pnpm seed
 *
 * The JSON under src/data is SEED INPUT, never runtime state (.TASKS.md item 1).
 * This turns it into rows: the ontology and the glossary become quads, wiki pages
 * become wiki_page rows, and everything operational lands in the tables 0003 added.
 *
 * IDEMPOTENT, and structurally rather than by convention. Every statement is an
 * upsert against a natural key, so running it twice leaves exactly the row counts
 * one run leaves. Quads go through `addQuads` from src/lib/db — the same function
 * the app writes with — which appends `change_log` in the same statement as the
 * quad and inserts nothing on a re-add, so a second run also logs nothing and the
 * oxigraph projection watermark stays honest.
 *
 * The whole load is ONE transaction: a seed that fails halfway leaves an empty
 * database rather than a half-modelled ontology nobody can tell is incomplete.
 */
import { createHash } from "node:crypto";

import { hashPassword } from "better-auth/crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ensureMembership } from "../src/lib/auth/bootstrap.ts";
import { addQuads } from "../src/lib/db/quads.ts";
import { withTransaction } from "../src/lib/db/pool.ts";
import { internTerm } from "../src/lib/db/terms.ts";

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "../seed/data");
const read = (name) => JSON.parse(readFileSync(path.join(DATA, `${name}.json`), "utf8"));

/** The published graph — same constant the exporter cuts a version from. */
const MAIN = "urn:weave:graph:main";

// .think.md: Bellbird entities are `bellbird:<kind>/<slug>` under this prefix.
// `weave:` is the product's own vocabulary (docs/standards/semantic-web.md).
const BELLBIRD = "https://ont.bellbird.coffee/";
const WEAVE = "https://weave.io/ontology/";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";
const OWL = "http://www.w3.org/2002/07/owl#";
const XSD_STR = "http://www.w3.org/2001/XMLSchema#string";
const XSD_BOOL = "http://www.w3.org/2001/XMLSchema#boolean";

// Two concept schemes, because there are two vocabularies and they are not the same
// vocabulary: the meta-model's kinds (shipped by the product) and Bellbird's own
// business glossary (authored by the client). `skos:inScheme` is what tells them
// apart now that a kind is a `skos:Concept` too.
const META_SCHEME = `${WEAVE}MetaModelScheme`;
const GLOSSARY_SCHEME = `${BELLBIRD}BusinessGlossaryScheme`;

/** The mock's clock. Authored labels say "Jul 18" and mean this year. */
const MOCK_YEAR = 2026;

const iri = (value) => ({ kind: "iri", value });
const lit = (value) => ({ kind: "literal", value: String(value) });

/** `bellbird:constraint/pci-dss` -> an absolute IRI. Relative IRIs are not terms. */
function expand(curie) {
  if (!curie.startsWith("bellbird:")) throw new Error(`not a bellbird CURIE: ${curie}`);
  return BELLBIRD + curie.slice("bellbird:".length);
}

/** Lowercase, punctuation-free, stable: "86'd" -> "86-d". */
function slug(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** kind id -> its class IRI: `task` -> `weave:Task`. */
const kindIri = (id) => `${WEAVE}${id[0].toUpperCase()}${id.slice(1)}`;

/**
 * "Jul 18" -> 2026-07-18T00:00:00Z. Used only where a table demands a real
 * TIMESTAMPTZ (`proposal.merged_at`, guarded by the baseline's proposal_merged_at check)
 * while the API renders the authored label beside it. Deterministic on purpose: a
 * clock reading here would make the second seed run differ from the first.
 */
function mockDate(label) {
  const parsed = Date.parse(`${label} ${MOCK_YEAR} UTC`);
  if (Number.isNaN(parsed)) throw new Error(`unparseable date label: ${label}`);
  return new Date(parsed).toISOString();
}

/**
 * Multi-row upsert keyed on `keys`, returning the stored rows.
 *
 * Re-running the seed after editing the JSON updates rows rather than skipping
 * them, which is why this is DO UPDATE and not DO NOTHING — DO NOTHING would also
 * return no rows, and the callers that need a generated id would break.
 *
 * `table`, the column names and `keys` all come from this file's own literals;
 * every value goes through a placeholder.
 */
async function upsert(x, table, rows, keys) {
  if (rows.length === 0) return [];
  const cols = Object.keys(rows[0]);
  const placeholders = (r) => cols.map((_, c) => "$" + String(r * cols.length + c + 1));
  const values = rows.map((_, r) => "(" + placeholders(r).join(", ") + ")").join(", ");
  const updates = cols.filter((c) => !keys.includes(c));
  const setList = updates.map((c) => `${c} = EXCLUDED.${c}`).join(", ");
  const onConflict = updates.length === 0 ? "DO NOTHING" : `DO UPDATE SET ${setList}`;
  const { rows: stored } = await x.query(
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES ${values}
     ON CONFLICT (${keys.join(", ")}) ${onConflict} RETURNING *`,
    rows.flatMap((row) => cols.map((c) => row[c])),
  );
  return stored;
}

// ---------------------------------------------------------------------------
// Graph -> quads
// ---------------------------------------------------------------------------

/**
 * Entities, relationships and the meta-model, as triples on the published graph.
 *
 * Connector predicates are `bellbird:<connector>` because that is what the product
 * already speaks: the saved SPARQL in refit-mock.html reads
 * `bellbird:constraint/pci-dss-compliance bellbird:influences ?x`.
 *
 * Canvas coordinates, hex colours and SVG marker config are NOT here — they are
 * rows in `presentation` (migrations/0007) built by `presentationRows` below. They
 * are facts about how one renderer draws the model, not about the business.
 */
function graphTriples(graph) {
  return [
    ...classTriples(graph),
    ...kindTriples(graph.kinds, graph.strata),
    ...connectorTriples(graph),
    ...nodeTriples(graph.nodes),
    ...edgeTriples(graph),
  ];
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
  }
  for (const [name, inverse] of Object.entries(graph.inverses)) {
    const s = iri(WEAVE + name);
    property(s, inverse);
    add(s, iri(`${OWL}inverseOf`), iri(BELLBIRD + inverse.of));
  }
  return triples;
}

/**
 * Presentation: `presentation` rows, not quads (migrations/0007).
 *
 * Node coordinates, kind colour/shape and connector line style — everything the
 * canvas needs and the ontology does not. Keys are the API's own field names, so
 * the pivot in src/lib/store/triples.ts reads them straight through.
 */
function presentationRows(graph) {
  const rows = [];
  const put = (subject, values) => {
    for (const [key, value] of Object.entries(values)) {
      rows.push({ iri: subject, key, value: String(value) });
    }
  };
  for (const node of graph.nodes) put(expand(node.iri), { x: node.x, y: node.y });
  for (const [id, kind] of Object.entries(graph.kinds)) {
    put(kindIri(id), { color: kind.color, shape: kind.shape, solid: kind.solid });
  }
  for (const [id, connector] of Object.entries(graph.connectors)) {
    put(BELLBIRD + id, {
      dash: connector.dash,
      markerStart: connector.markerStart,
      markerEnd: connector.markerEnd,
      weight: connector.weight,
    });
  }
  return rows;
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
function termTriples(terms, nodeIriById) {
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

// ---------------------------------------------------------------------------
// Provenance — append-only, hash-chained (the baseline)
// ---------------------------------------------------------------------------

/** Ascending string compare, 0 when equal — so ties fall through to the next key. */
function cmp(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** JSON with object keys sorted at every depth, so the hash input is stable. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  const entries = Object.keys(value)
    .sort()
    .map((k) => JSON.stringify(k) + ":" + canonical(value[k]));
  return `{${entries.join(",")}}`;
}

/**
 * the baseline fixes what the chain covers — (seq, prev_hash, actor_id, activity, target,
 * payload, created_at) — but not the bytes. Defined here, once: sha256 over the
 * canonical JSON of those seven in that order, prev_hash as lowercase hex (null for
 * genesis), created_at as its ISO-8601 string. A verifier must reproduce exactly this.
 */
function chainHash(row) {
  const input = canonical([
    row.seq,
    row.prevHash === null ? null : row.prevHash.toString("hex"),
    row.actorId,
    row.activity,
    row.target,
    row.payload,
    row.createdAt,
  ]);
  return createHash("sha256").update(input).digest();
}

/**
 * The ledger is append-only and its trigger blocks UPDATE and DELETE, so this is the
 * one loader that cannot upsert. Idempotency comes from `external_id`: rows already
 * present are skipped, and anything new chains onto the current tip.
 */
async function seedProvenance(x, log) {
  const { rows: seen } = await x.query("SELECT external_id FROM provenance");
  const have = new Set(seen.map((r) => r.external_id));
  const pending = log
    .filter((a) => !have.has(a.id))
    // The activity feed is authored newest-first; the ledger is oldest-first, so the
    // chain runs the same direction time does.
    .map((a) => ({
      ...a,
      // `date` is the day and `dayFraction` the position within it — the same two
      // numbers the timeline axis renders, so the ledger and the axis cannot disagree.
      createdAt: new Date(
        Date.parse(`${a.date}T00:00:00Z`) + Math.round(a.dayFraction * 86_400_000),
      ).toISOString(),
    }))
    // Ties broken by id so the chain — and therefore every hash in it — is the same
    // whatever order the JSON happens to be in.
    .sort((a, b) => cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id));
  if (pending.length === 0) return 0;

  const { rows: tip } = await x.query(
    "SELECT hash FROM provenance ORDER BY seq DESC LIMIT 1",
  );
  let prevHash = tip.length === 0 ? null : tip[0].hash;

  for (const activity of pending) {
    const { rows } = await x.query("SELECT nextval('provenance_seq_seq') AS seq");
    const row = {
      seq: Number(rows[0].seq),
      prevHash,
      actorId: activity.agent,
      activity: activity.type,
      // The fixture's prov:used / prov:generated are display labels ("v14",
      // "draft (6 changes)"), not IRIs, and `target` is documented as an IRI or a
      // wiki path. Nothing here is either, so it stays NULL rather than carrying a
      // string that would not resolve.
      target: null,
      payload: {
        label: activity.activity,
        when: activity.when,
        date: activity.date,
        day: activity.day,
        dayFraction: activity.dayFraction,
        used: activity.used,
        generated: activity.generated,
        ...(activity.onBehalfOf === undefined ? {} : { onBehalfOf: activity.onBehalfOf }),
        ...(activity.revisionOf === undefined ? {} : { revisionOf: activity.revisionOf }),
        ...(activity.plan === undefined ? {} : { plan: activity.plan }),
      },
      createdAt: activity.createdAt,
    };
    prevHash = chainHash(row);
    await x.query(
      `INSERT INTO provenance (seq, prev_hash, hash, actor_id, activity, target, payload, created_at, external_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        row.seq,
        row.prevHash,
        prevHash,
        row.actorId,
        row.activity,
        row.target,
        row.payload,
        row.createdAt,
        activity.id,
      ],
    );
  }
  return pending.length;
}

// ---------------------------------------------------------------------------
// Loaders — one per dataset
// ---------------------------------------------------------------------------

async function seedMembers(x, members, agents) {
  await upsert(
    x,
    "principal",
    // `you` is not stored as such: it says "this row is the person asking", which is
    // a property of the REQUEST. What IS stored is who the deployment demos as (the
    // fallback for an unauthenticated read), and members.json's `you: true` is the one
    // place the fixture states that.
    //
    // NO `role` — the baseline never had the column. members.json's `role` is the PERMISSION,
    // and it lands in Better Auth's `member` table via seedAccounts below.
    members.map((m) => ({
      is_persona: m.you === true,
      id: m.id,
      type: m.type,
      name: m.name,
      title: m.title,
      email: m.email,
      initials: m.initials,
      status: m.status,
      last_active: m.lastActive,
    })),
    ["id"],
  );
  await upsert(
    x,
    "prov_agent",
    Object.entries(agents).map(([name, a]) => ({
      name,
      initials: a.initials,
      type: a.type,
      mcp: a.mcp ?? false,
    })),
    ["name"],
  );
}

async function seedIntegrations(x, data) {
  await upsert(
    x,
    "integration",
    data.integrations.map((i) => ({
      name: i.name,
      category: i.category,
      monogram: i.monogram,
      color: i.color,
      status: i.status,
      last_sync: i.lastSync ?? null,
      host: i.host ?? null,
      description: i.description,
    })),
    ["name"],
  );
  await upsert(
    x,
    "ingest_source",
    data.ingestSources.map((name) => ({ name })),
    ["name"],
  );
}

async function seedModels(x, models) {
  await upsert(
    x,
    "ai_provider",
    models.providers.map((p) => ({
      name: p.name,
      status: p.status,
      latency_ms: p.latencyMs ?? null,
      host: p.host ?? null,
      base_url: p.baseUrl ?? null,
    })),
    ["name"],
  );
  const tiers = Object.entries(models.tiers);
  await upsert(
    x,
    "model_tier",
    tiers.map(([tier, t]) => ({ tier, hint: t.hint })),
    ["tier"],
  );
  await upsert(
    x,
    "model_tier_option",
    tiers.flatMap(([tier, t]) =>
      t.options.map((model) => ({ tier, model, is_selected: model === t.selected })),
    ),
    ["tier", "model"],
  );
  await upsert(
    x,
    "ai_budget",
    [
      {
        id: true,
        monthly_cap_usd: models.budget.monthlyCapUsd,
        spend_usd: models.budget.spendUsd,
        alert_at_pct: models.budget.alertAtPct,
        hard_stop: models.budget.hardStop,
        resets_on: models.budget.resetsOn,
      },
    ],
    ["id"],
  );
  await upsert(
    x,
    "ai_usage",
    Object.entries(models.usage30d).flatMap(([dimension, rows]) =>
      rows.map((r) => ({
        dimension,
        group_name: r.group,
        tokens: r.tokens,
        runs: r.runs,
      })),
    ),
    ["dimension", "group_name"],
  );
}

async function seedProposals(x, data, versions) {
  for (const p of data.proposals) {
    const graphId = await internTerm(x, iri(`urn:weave:branch:${p.id}`));
    await upsert(
      x,
      "proposal",
      [
        {
          id: p.id,
          graph_id: graphId,
          title: p.name,
          status: p.status,
          author_id: p.owner,
          created_at: mockDate(p.opened),
          merged_at: p.mergedOn === undefined ? null : mockDate(p.mergedOn),
          intent: p.intent,
          opened_label: p.opened,
          merged_label: p.mergedOn ?? null,
          reported_approvals: p.approvals,
        },
      ],
      ["id"],
    );
    await upsert(
      x,
      "proposal_change",
      p.changes.map((c, seq) => ({
        proposal_id: p.id,
        seq,
        actor_id: p.owner,
        // §7 keeps ONE discriminated change table, so the display shape rides in the
        // payload rather than growing columns. Gate 3 left MOD open — "a DEL+ADD pair
        // or a payload convention" — and this takes the payload branch: one authored
        // change is one row, and splitting it into two would misreport the change
        // count and lose the note that explains the pair.
        kind: { ADD: "QUAD_ADD", MOD: "QUAD_ADD", DEL: "QUAD_DEL", PAGE: "PAGE_UPSERT" }[
          c.tag
        ],
        payload: { entity: c.entity, kind: c.kind, tag: c.tag, note: c.note },
        reviewed: c.reviewed,
      })),
      ["proposal_id", "seq"],
    );
    for (const [seq, conflict] of p.conflicts.entries()) {
      const [stored] = await upsert(
        x,
        "proposal_conflict",
        [{ proposal_id: p.id, seq, question: conflict.question }],
        ["proposal_id", "seq"],
      );
      await upsert(
        x,
        "proposal_conflict_option",
        conflict.options.map((o, ix) => ({
          conflict_id: stored.id,
          ix,
          label: o.label,
          source: o.source,
          is_picked: conflict.pick === ix,
        })),
        ["conflict_id", "ix"],
      );
    }
  }

  await upsert(
    x,
    "version_diff",
    Object.entries(data.tripleDiffs).map(([version_id, d]) => ({
      version_id,
      label: d.label,
    })),
    ["version_id"],
  );
  for (const [versionId, diff] of Object.entries(data.tripleDiffs)) {
    let seq = 0;
    const lines = diff.groups.flatMap((g) =>
      g.triples.map((t) => ({
        version_id: versionId,
        seq: seq++,
        subject: g.subject,
        provenance: g.provenance,
        op: t.op,
        text: t.text,
      })),
    );
    await upsert(x, "version_diff_line", lines, ["version_id", "seq"]);
  }

  const mainId = await internTerm(x, iri(MAIN));
  await upsert(
    x,
    "model_version",
    versions.map((v) => ({
      id: v.id,
      graph_id: mainId,
      published_at_label: v.publishedAt,
      published_by: v.by,
      is_current: v.current,
    })),
    ["id"],
  );
}

/** "completed Jul 21" -> "Jul 21": the date out of an authored status label. */
function endLabel(when) {
  const match = /([A-Z][a-z]{2} \d{1,2})/.exec(when);
  if (match === null) throw new Error(`no date in interview label: ${when}`);
  return match[1];
}

async function seedInterviews(x, data) {
  const requests = data.requests;
  await upsert(
    x,
    "interview_request",
    requests.map((r) => ({
      id: r.id,
      topic: r.topic,
      goal: r.goal,
      status: r.status,
      when_label: r.when,
      reported_claims: r.claims,
    })),
    ["id"],
  );
  await upsert(
    x,
    "interview_request_sme",
    requests.flatMap((r) => r.smes.map((sme) => ({ request_id: r.id, sme }))),
    ["request_id", "sme"],
  );
  await upsert(
    x,
    "interview_request_technique",
    requests.flatMap((r) =>
      r.technique.map((technique) => ({ request_id: r.id, technique })),
    ),
    ["request_id", "technique"],
  );

  const byId = new Map(requests.map((r) => [r.id, r]));
  // A session exists only where an interview actually started: the live one and the
  // completed one. 'draft' and 'sent' requests have nothing to record yet.
  const session = async (requestId, status) => {
    const request = byId.get(requestId);
    await upsert(
      x,
      "interview_session",
      [
        {
          id: requestId,
          request_id: requestId,
          // Names, not principal ids: SMEs include people who are not workspace
          // members at all (Rod Sampera), so the name is the only key that covers
          // everyone the fixture interviews.
          subject_id: request.smes[0],
          technique: request.technique[0],
          status,
          created_by: "Gareth Williams",
          // The request's own label says when it ended ("completed Jul 21"), so the
          // date is read off it rather than hardcoded — the next session to complete
          // must not inherit this one's date.
          ended_at: status === "complete" ? mockDate(endLabel(request.when)) : null,
        },
      ],
      ["id"],
    );
  };

  await session(data.session.interviewId, "in_progress");
  await upsert(
    x,
    "interview_utterance",
    data.session.transcript.map((m, seq) => ({
      session_id: data.session.interviewId,
      seq,
      speaker: m.who,
      speaker_name: m.who === "ai" ? null : byId.get(data.session.interviewId).smes[0],
      ref: null,
      text: m.text,
    })),
    ["session_id", "seq"],
  );

  const resultsId = data.results.interviewId;
  await session(resultsId, "complete");
  const stored = await upsert(
    x,
    "interview_utterance",
    data.results.transcript.map((u, seq) => ({
      session_id: resultsId,
      seq,
      speaker: u.who === "ai" ? "ai" : "sme",
      speaker_name: u.who === "ai" ? null : u.who,
      ref: u.id,
      text: u.text,
    })),
    ["session_id", "seq"],
  );
  const idByRef = new Map(stored.map((r) => [r.ref, r.id]));

  await upsert(
    x,
    "interview_claim",
    data.results.claims.map((c, seq) => ({
      session_id: resultsId,
      seq,
      utterance_id: idByRef.get(c.utterance),
      text: c.text,
      // The API talks in whole percent (0-100); the baseline stores the 0-1 fraction a
      // confidence actually is. One multiplication at each edge, no lost precision.
      confidence: c.confidence / 100,
      technique: c.technique,
      status: "pending",
      mutation_tag: c.mutation?.tag ?? null,
      mutation_label: c.mutation?.label ?? null,
      wiki_draft: c.wikiDraft ?? null,
    })),
    ["session_id", "seq"],
  );

  const [conflict] = await upsert(
    x,
    "interview_conflict",
    [{ session_id: resultsId, seq: 0, question: data.results.conflict.question }],
    ["session_id", "seq"],
  );
  await upsert(
    x,
    "interview_conflict_option",
    data.results.conflict.options.map((o, ix) => ({
      conflict_id: conflict.id,
      ix,
      who: o.who,
      claim: o.claim,
      utterance_id: idByRef.get(o.utterance),
    })),
    ["conflict_id", "ix"],
  );
}

async function seedWiki(x, wiki, graphId) {
  await upsert(
    x,
    "wiki_section",
    Object.entries(wiki.sections).map(([key, label]) => ({ key, label })),
    ["key"],
  );
  const pages = await upsert(
    x,
    "wiki_page",
    wiki.pages.map((p) => ({
      graph_id: graphId,
      path: p.id,
      // ponytail: the schema's `body: string[]` is paragraphs, stored joined by a
      // blank line and split back on read — which is also exactly what the OKF
      // exporter wants to write to a .md file. Ceiling: a paragraph containing a
      // blank line would come back as two. Upgrade path if the wiki ever grows real
      // block structure: parse markdown on read instead of splitting.
      body: p.body.join("\n\n"),
      // `resource` rather than `entities`: that is the frontmatter key the wiki
      // schema documents and docs/scripts/generate_graph.py compiles from.
      frontmatter: {
        title: p.title,
        type: p.type,
        tags: p.tags,
        resource: p.entities,
        by: p.by,
        when: p.when,
        ...(p.governanceDoc === undefined ? {} : { governanceDoc: p.governanceDoc }),
      },
    })),
    ["graph_id", "path"],
  );

  const idByPath = new Map(pages.map((p) => [p.path, p.id]));
  for (const page of wiki.pages) {
    const revisions = await upsert(
      x,
      "wiki_revision",
      (page.revisions ?? []).map((r, seq) => ({
        page_id: idByPath.get(page.id),
        seq,
        who: r.who,
        when_label: r.when,
        what: r.what,
      })),
      ["page_id", "seq"],
    );
    const bySeq = new Map(revisions.map((r) => [r.seq, r.id]));
    await upsert(
      x,
      "wiki_revision_diff",
      (page.revisions ?? []).flatMap((r, seq) =>
        (r.diff ?? []).map((d, ix) => ({
          revision_id: bySeq.get(seq),
          ix,
          op: d.op,
          text: d.text,
        })),
      ),
      ["revision_id", "ix"],
    );
  }
}

/**
 * Governance documents, statements and SHACL shape DEFINITIONS.
 *
 * `governance.json` still carries `targets` and `fails` per rule because
 * `RuleSchema` requires them and `test/store-fixture.ts` parses the file through it
 * — but they are DERIVED to equal what the live validator computes off `graph.json`,
 * not authored. Regenerate them when the shapes or the model change; an authored
 * number here is the contradiction docs/risks.md item 17 objects to. Nothing below
 * reads them: a shape's targets and fails are validation results, computed on demand
 * and cached ~1h per named graph.
 */
async function seedGovernance(x, gov) {
  await upsert(
    x,
    "gov_document",
    gov.documents.map((d) => ({ name: d.name, category: d.category })),
    ["name"],
  );
  // Definitions only. `fails` and `targets` are validation RESULTS: Gate 3 decided
  // those are computed on demand and cached ~1h per named graph (.TASKS.md item 5),
  // and seeding them would freeze a report that must be recomputed to mean anything.
  // Shapes that left the fixture must leave the database, or a workspace keeps
  // validating a rule nobody can see the definition of. `gov_statement.shape_id` is
  // ON DELETE SET NULL, so a statement whose shape is retired becomes what 0003 calls
  // "recorded only" rather than dangling.
  await x.query(`DELETE FROM shacl_shape WHERE id <> ALL ($1::text[])`, [
    gov.rules.map((r) => r.id),
  ]);
  await upsert(
    x,
    "shacl_shape",
    gov.rules.map((r) => ({
      id: r.id,
      target_kind: r.targetKind,
      target_label: r.targetLabel,
      path: r.path,
      severity: r.severity,
      constraint_: r.constraint,
      message: r.message,
      source: r.source ?? null,
      note: r.note ?? null,
    })),
    ["id"],
  );
  await upsert(
    x,
    "gov_statement",
    gov.statements.map((s) => ({
      name: s.name,
      document: s.document,
      section: s.section,
      quote: s.quote,
      rfc: s.rfc,
      shape_id: s.shape,
      modelled_as: s.modelledAs ?? null,
    })),
    ["name"],
  );
  await upsert(
    x,
    "gov_statement_dictates",
    gov.statements.flatMap((s) =>
      (s.dictates ?? []).map((node_id) => ({ statement_name: s.name, node_id })),
    ),
    ["statement_name", "node_id"],
  );
}

async function seedGoals(x, goals) {
  await upsert(
    x,
    "goal",
    goals.map((g) => ({
      id: g.id,
      name: g.name,
      measure: g.measure ?? null,
      driver_node_id: g.driver ?? null,
    })),
    ["id"],
  );
  await upsert(
    x,
    "goal_link",
    goals.flatMap((g) => g.links.map((node_id) => ({ goal_id: g.id, node_id }))),
    ["goal_id", "node_id"],
  );
}

/**
 * A sign-in-able account per human member — so `docker compose up` produces a demo
 * anybody can open, not a login screen with no valid credential behind it.
 *
 * Better Auth owns `user` and `account` (migrations/0002), and this writes those two
 * tables directly. That is safe because the only thing it needs from Better Auth is
 * the password hash, and `better-auth/crypto` exports `hashPassword` as a plain
 * module — no server config, no BETTER_AUTH_SECRET, no HTTP endpoint, and no `@/…`
 * alias for scripts/ts-resolve.mjs to choke on. (e2e/personas.ts says the only
 * honest ways to make an account are the HTTP or server API. That was true when it
 * was written and is not any more; the comment is stale and that file is owned
 * elsewhere.)
 *
 * IDEMPOTENT despite a per-call random salt: an existing account is skipped before
 * anything is hashed, so the stored hash never churns and a second run writes zero
 * rows. Ids are derived from the email rather than generated, so a re-run of a
 * partially-seeded database converges instead of duplicating.
 *
 * e2e/preflight.ts signs in FIRST and only signs up on failure, so seeded accounts
 * make the suite faster rather than breaking it — as long as the password matches,
 * which is why the literal below is e2e/personas.ts's `PERSONA_PASSWORD` default and
 * why both read the same E2E_PASSWORD override.
 */
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- local demo fixture, see above
const DEMO_PASSWORD = process.env.E2E_PASSWORD ?? "bellbird-e2e-persona";

/** Stable per-email id, so re-seeding cannot mint a second row for one person. */
const authId = (prefix, email) =>
  `seed-${prefix}-${createHash("sha256").update(email).digest("hex").slice(0, 24)}`;

/*
 * The demo workspace's RBAC roles (.SPEC.md §2, src/lib/auth/access.ts) come straight
 * off members.json's `role` — the ONE role vocabulary (decided 2026-07-29). There used
 * to be a `PERSONA_ROLES` map here, keyed by email, beside a JSON file keyed by email:
 * the same duplication at the fixture layer that `principal.role` was at the schema
 * layer, and it went the same way.
 *
 * Gareth is the architect and the deployment's founder, so he holds the bootstrap
 * grant — Owner AND Steward. Shelley holds a BARE Steward on purpose: the Steward is
 * §3's "named ontology owner", the person who works the review queue, and Owner keeps
 * merge only so the deployment is not locked out if that person leaves. With the two
 * separated, the demo can show a Steward merging and still being refused the members
 * screen, which is the whole point of the middle two rows of the matrix.
 */
async function seedAccounts(x, members) {
  const people = members.filter((m) => m.type === "person" && m.email);
  const { rows: existing } = await x.query(
    `SELECT lower(email) AS email FROM "user" WHERE lower(email) = ANY ($1::text[])`,
    [people.map((m) => m.email.toLowerCase())],
  );
  const have = new Set(existing.map((r) => r.email));
  const pending = people.filter((m) => !have.has(m.email.toLowerCase()));

  // The mock's clock again: a `now()` here would make the second seed differ from
  // the first on any database where the first run only got halfway.
  const when = mockDate("Jul 18");
  for (const member of pending) {
    const userId = authId("user", member.email);
    await x.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, false, $4, $4) ON CONFLICT DO NOTHING`,
      [userId, member.name, member.email, when],
    );
    await x.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
       VALUES ($1, $2, 'credential', $2, $3, $4, $4) ON CONFLICT (id) DO NOTHING`,
      [authId("account", member.email), userId, await hashPassword(DEMO_PASSWORD), when],
    );
  }

  // Membership runs for EVERY persona, not just the ones just created: the accounts
  // may predate this file (the seed is idempotent and older databases exist), and a
  // persona with no member row would be refused every mutation. `ensureMembership` is
  // the same function the first-sign-up hook calls, so both paths agree on the shape
  // of the rows and on there being exactly one organization.
  for (const member of people) {
    await ensureMembership(x, authId("user", member.email), member.role);
  }
  return pending.length;
}

async function seedNotifications(x, notifications) {
  await upsert(
    x,
    "notification",
    // `unread` is not stored: it is COUNT(*) FILTER (WHERE NOT read) at read time.
    notifications.map((n) => ({
      id: n.id,
      category: n.category,
      read: n.read,
      title: n.title,
      body: n.body,
      context: n.context,
      when_label: n.when,
      link_section: n.link.section,
      link_sub: n.link.sub,
      link_tab: n.link.tab ?? null,
    })),
    ["id"],
  );
}

// ---------------------------------------------------------------------------

const run = async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const graph = read("graph");
  const nodeIriById = new Map(graph.nodes.map((n) => [n.id, expand(n.iri)]));

  const counts = await withTransaction(async (tx) => {
    const quads = await addQuads(tx, MAIN, [
      ...graphTriples(graph),
      ...termTriples(read("terms"), nodeIriById),
    ]);
    await upsert(tx, "presentation", presentationRows(graph), ["iri", "key"]);
    const mainId = await internTerm(tx, iri(MAIN));

    const members = read("members");
    await seedMembers(tx, members, read("activity").agents);
    const accounts = await seedAccounts(tx, members);
    await seedNotifications(tx, read("notifications"));
    await seedIntegrations(tx, read("integrations"));
    await seedModels(tx, read("models"));
    await seedGoals(tx, read("goals"));
    await seedGovernance(tx, read("governance"));
    await seedProposals(tx, read("proposals"), graph.versions);
    await seedInterviews(tx, read("interviews"));
    await seedWiki(tx, read("wiki"), mainId);
    const provenance = await seedProvenance(tx, read("activity").log);
    return { quads, provenance, accounts };
  });

  console.log(
    `seeded: ${counts.quads} new quad(s), ${counts.provenance} new ledger row(s), ` +
      `${counts.accounts} new sign-in account(s)`,
  );
  console.log("(zero on a re-run is the point — everything else upserts in place)");
};

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
