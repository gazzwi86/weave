#!/usr/bin/env node
/**
 * Regenerates the shared eval fixtures from seed/data/graph.json so they track
 * the seed, not a hand-copied snapshot: graph.ttl (the full seeded instance
 * graph, loaded into urn:weave:graph:main by the harness), ontology-summary.txt
 * (byte-format of src/lib/store/ontology.ts ontologySummary()) and prefixes.txt
 * (PROMPT_PREFIXES). Run `node prompts/evals/fixtures/gen.mjs` after a seed
 * change and commit the outputs.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const graph = JSON.parse(
  await readFile(path.join(here, "..", "..", "..", "seed", "data", "graph.json"), "utf8"),
);

const BELLBIRD = "https://ont.bellbird.coffee/";
const WEAVE = "https://weave.io/ontology/";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";

const kindIri = (id) => `${WEAVE}${id[0].toUpperCase()}${id.slice(1)}`;
const expand = (iri) => iri.replace(/^bellbird:/, BELLBIRD).replace(/^weave:/, WEAVE);
const ttlString = (value) =>
  `"${String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

// graph.ttl — same triples scripts/seed.mjs derives for nodes and edges.
const lines = [];
for (const node of graph.nodes) {
  const s = `<${expand(node.iri)}>`;
  lines.push(`${s} <${RDF}type> <${kindIri(node.kind)}> .`);
  lines.push(`${s} <${RDFS}label> ${ttlString(node.name)} .`);
  lines.push(`${s} <${WEAVE}nodeId> ${ttlString(node.id)} .`);
  lines.push(`${s} <${WEAVE}status> ${ttlString(node.status)} .`);
  lines.push(`${s} <${WEAVE}domain> ${ttlString(node.domain)} .`);
  if (node.description !== undefined) {
    lines.push(`${s} <${RDFS}comment> ${ttlString(node.description)} .`);
  }
}
const nodeIri = new Map(graph.nodes.map((n) => [n.id, expand(n.iri)]));
for (const edge of graph.edges) {
  lines.push(
    `<${nodeIri.get(edge.source)}> <${BELLBIRD}${edge.connector}> <${nodeIri.get(edge.target)}> .`,
  );
}
// Kind classes carry weave:kindId + labels so kind-of queries resolve.
for (const [id, kind] of Object.entries(graph.kinds)) {
  const s = `<${kindIri(id)}>`;
  lines.push(`${s} <${RDFS}label> ${ttlString(kind.label)} .`);
  lines.push(`${s} <${WEAVE}kindId> ${ttlString(id)} .`);
  lines.push(`${s} <${SKOS}definition> ${ttlString(kind.description)} .`);
}
await writeFile(path.join(here, "graph.ttl"), lines.join("\n") + "\n");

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
].join("\n");
await writeFile(path.join(here, "ontology-summary.txt"), summary + "\n");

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
  `fixtures: ${graph.nodes.length} nodes, ${graph.edges.length} edges written.`,
);
