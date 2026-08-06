#!/usr/bin/env node
/**
 * Regenerates the shared eval fixtures from seed/data/graph.json so they track
 * the seed, not a hand-copied snapshot. The triples come from the SAME
 * derivation the seeder loads (scripts/graph-triples.mjs — council 2026-07-30,
 * O1: the previous hand-rolled subset omitted the TBox, subClassOf, custom
 * properties and edge reification, and escaped literals by hand). Outputs:
 * graph.ttl (dumped by oxigraph, loaded into urn:weave:graph:main by the
 * harness), kinds.json (the kind ids, for the json_kinds_valid check),
 * ontology-summary.txt and ontology-index.txt (byte-formats of src/lib/store/ontology.ts
 * ontologySummary() and ontologyIndex()) and prefixes.txt (PROMPT_PREFIXES). Run
 * `node prompts/evals/fixtures/gen.mjs` after a seed change and commit.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import oxigraph from "oxigraph";

import {
  BELLBIRD,
  graphTriples,
  kindIri,
  RDF,
  RDFS,
  SKOS,
  WEAVE,
} from "../../../scripts/graph-triples.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const graph = JSON.parse(
  await readFile(path.join(here, "..", "..", "..", "seed", "data", "graph.json"), "utf8"),
);

// graph.ttl — the full seeded graph, serialized by oxigraph so literal
// escaping is the parser's problem, not ours.
const store = new oxigraph.Store();
const term = (t) =>
  t.kind === "iri" ? oxigraph.namedNode(t.value) : oxigraph.literal(t.value);
for (const { s, p, o } of graphTriples(graph)) {
  store.add(oxigraph.quad(term(s), term(p), term(o)));
}
await writeFile(
  path.join(here, "graph.ttl"),
  store.dump({
    format: "application/n-triples",
    from_graph_name: oxigraph.defaultGraph(),
  }),
);

// kinds.json — the conformance vocabulary for checks.mjs json_kinds_valid.
await writeFile(
  path.join(here, "kinds.json"),
  // Indented, because prettier owns this file too and a one-line array would
  // come back reformatted on every run: a phantom diff on a fixture nobody
  // changed is how the real drift stops being noticed.
  JSON.stringify(Object.keys(graph.kinds).sort(), null, 2) + "\n",
);

// wiki.json — the seeded wiki, for the harness's `get_wiki_page` tool
// (prompts/evals/lib/tools.mjs). drift.detect and insights.suggest declare it,
// and a tool answering from the live database would make those cases grade
// differently every time someone edits a page.
const wiki = JSON.parse(
  await readFile(path.join(here, "..", "..", "..", "seed", "data", "wiki.json"), "utf8"),
);
await writeFile(
  path.join(here, "wiki.json"),
  JSON.stringify(
    wiki.pages.map(({ id, title, type, tags, entities, body }) => ({
      path: id,
      title,
      // ponytail: the seeder's own body join, and no {{ent:…}} expansion. A
      // model quoting a page quotes what this tool returned, and the verbatim
      // check reads the same string, so the two agree. Expand the tokens the
      // day a case grades the rendered page rather than the stored one.
      frontmatter: { type, tags, entities },
      body: body.join("\n\n"),
    })),
    null,
    2,
  ) + "\n",
);

// ontology-summary.txt — the exact line format of ontologySummary().
const labelOf = new Map([
  ...Object.entries(graph.kinds).map(([id, kind]) => [kindIri(id), kind.label]),
  ...Object.entries(graph.classes).map(([name, cls]) => [`${WEAVE}${name}`, cls.label]),
  ...Object.entries(graph.strata).map(([, s]) => [`${WEAVE}${s.class}`, s.label]),
]);
const line = ({ iri, label, note, domain, range }) => {
  const head = `- <${iri}> "${label ?? iri}"`;
  const dr =
    domain != null || range != null ? ` [${domain ?? "?"} → ${range ?? "?"}]` : "";
  const tail = note == null ? "" : ` — ${note}`;
  return head + dr + tail;
};
// Datatype properties — the third block ontology.ts's renderSummary adds
// (§9 of the epic plan, task 1/2): one line per kind.properties entry,
// domain-labelled, options joined the same way propertyLine does.
const propertyLine = ({ iri, label, domain, options }) => {
  const head = `- <${iri}> "${label ?? iri}"`;
  const on = domain == null ? "" : ` on ${domain}`;
  const opts = options == null ? "" : `: one of ${options}`;
  return `${head}${on}${opts}`;
};
const properties = Object.entries(graph.kinds)
  .flatMap(([, kind]) =>
    (kind.properties ?? []).map((prop) => ({
      iri: `${BELLBIRD}${prop.key}`,
      label: prop.label,
      domain: kind.label,
      options:
        prop.options === undefined || prop.options.length === 0
          ? null
          : [...prop.options].sort().join(" | "),
    })),
  )
  .sort((a, b) => a.iri.localeCompare(b.iri));

const summary = [
  "Classes (kinds):",
  ...Object.entries(graph.kinds)
    .map(([id, kind]) => ({ id, iri: kindIri(id), ...kind }))
    .sort((a, b) => a.iri.localeCompare(b.iri))
    .map((k) => line({ iri: k.iri, label: k.label, note: k.description })),
  "",
  "Connectors (predicates between instances) [domain → range]:",
  ...Object.entries(graph.connectors)
    .map(([id, c]) => ({ iri: `${BELLBIRD}${id}`, ...c }))
    .sort((a, b) => a.iri.localeCompare(b.iri))
    .map((c) =>
      line({
        iri: c.iri,
        label: c.label,
        note: c.description,
        domain: labelOf.get(`${WEAVE}${c.domain}`) ?? null,
        range: labelOf.get(`${WEAVE}${c.range}`) ?? null,
      }),
    ),
  "",
  "Datatype properties (literal values on instances) [on kind]:",
  ...properties.map(propertyLine),
].join("\n");
await writeFile(path.join(here, "ontology-summary.txt"), summary + "\n");

// ontology-index.txt — the line format of ontologyIndex(), which is what
// nl2sparql.generate reads instead of the summary now that it carries graph
// tools. Generated from the same rows for the same reason the summary is: a
// hand-copied index drifts from the seed the moment either moves.
const indexName = ({ iri, label }) => `- "${label ?? iri}" <${iri}>`;
const blockOf = (heading, start) => {
  const at = summary.indexOf(heading);
  const body = summary.slice(at + heading.length).split("\n\n")[0];
  return [
    start,
    ...body
      .split("\n")
      .filter((l) => l.startsWith("- <"))
      .map((l) => {
        const m = /^- <([^>]+)> "([^"]+)"/.exec(l);
        return indexName({ iri: m[1], label: m[2] });
      }),
  ];
};
await writeFile(
  path.join(here, "ontology-index.txt"),
  [
    ...blockOf("Classes (kinds):", "Classes (kinds):"),
    "",
    ...blockOf(
      "Connectors (predicates between instances) [domain → range]:",
      "Connectors (predicates between instances):",
    ),
    "",
    ...blockOf(
      "Datatype properties (literal values on instances) [on kind]:",
      "Datatype properties (literal values on instances):",
    ),
  ].join("\n") + "\n",
);

// kind-lines.txt — the kind list the rule-draft route renders into
// governance.shape (src/app/api/v1/governance/rule-draft/route.ts kindLines).
await writeFile(
  path.join(here, "kind-lines.txt"),
  Object.entries(graph.kinds)
    .map(([id, kind]) => `- ${id}: ${kind.label} — ${kind.description}`)
    .join("\n") + "\n",
);

// style-block.txt — the house prose block, lifted from its ONE source
// (src/lib/prose/validate.ts STYLE_BLOCK) rather than copied. A parity case in
// src/lib/prompts/evals-harness.test.ts fails if the two drift.
const validateSrc = await readFile(
  path.join(here, "..", "..", "..", "src", "lib", "prose", "validate.ts"),
  "utf8",
);
const block = /export const STYLE_BLOCK = `([\s\S]*?)`\.trim\(\)/.exec(validateSrc);
if (block === null) throw new Error("STYLE_BLOCK not found in src/lib/prose/validate.ts");
await writeFile(
  path.join(here, "style-block.txt"),
  block[1].replaceAll("\\`", "`").trim() + "\n",
);

await writeFile(
  path.join(here, "prefixes.txt"),
  `PREFIX rdf: <${RDF}>
PREFIX rdfs: <${RDFS}>
PREFIX skos: <${SKOS}>
PREFIX weave: <${WEAVE}>
PREFIX bellbird: <${BELLBIRD}>
All instance data lives in GRAPH <urn:weave:graph:main> — always wrap patterns in it.
`,
);
console.log(
  `fixtures: ${store.size} triples from ${graph.nodes.length} nodes, ${graph.edges.length} edges.`,
);
