/**
 * The graph tools, backed by the FIXTURE graph instead of the live one.
 *
 * A prompt declares `tools:` in its frontmatter and the app hands it
 * `modelTools()` over the workspace's real database (src/lib/ai/tools.ts). An
 * eval must not do that: the same case would grade differently the day someone
 * seeds a new entity, which is the same reason the `sparql` check executes
 * against `fixtures/graph.ttl` rather than the running store. So a graded tool
 * call reads `fixtures/graph.ttl` — regenerated from the seed by
 * `fixtures/gen.mjs`, committed, and identical on every machine.
 *
 * WHAT IS MIRRORED, AND WHAT IS PINNED. The tool NAMES and their input schemas
 * are the registry's (src/lib/tools/registry.ts), rewritten here in plain JS
 * with the same zod the registry uses, because the harness runs under `node`
 * and cannot import TypeScript. `src/lib/prompts/evals-harness.test.ts` fails if
 * the two drift, the same way the render and SPARQL-guard mirrors are pinned.
 * The BODIES are not mirrored and are not meant to be: the app's `search` is
 * hybrid keyword+semantic over Postgres, and this one is a substring scan over a
 * TTL file. A case grades whether the model looked something up and what it did
 * with the answer, not whether the retrieval stack ranks well.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { fixtureStore } from "./sparql.mjs";

const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";
const BELLBIRD = "https://ont.bellbird.coffee/";
const MAIN_GRAPH = "urn:weave:graph:main";

export const FIXTURE_GRAPH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "fixtures",
  "graph.ttl",
);

/**
 * Same character budget src/lib/ai/tools.ts spends on a tool result. A 14B
 * window is the constraint, and it does not care which store the answer came
 * from.
 */
const RESULT_BUDGET = 6000;

const forModel = (value) => {
  const whole = JSON.stringify(value);
  return whole.length <= RESULT_BUDGET
    ? whole
    : `${whole.slice(0, RESULT_BUDGET)}\n[truncated: the result did not fit ${RESULT_BUDGET} characters. Ask for less.]`;
};

const ALL_SQL = `
  SELECT ?iri ?label ?type ?comment WHERE {
    GRAPH <${MAIN_GRAPH}> {
      ?iri <${RDFS}label> ?label .
      ?iri <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> ?type .
      OPTIONAL { ?iri <${RDFS}comment> ?comment }
    }
  }`;

const EDGE_SQL = `
  SELECT ?s ?p ?o WHERE {
    GRAPH <${MAIN_GRAPH}> {
      ?s ?p ?o .
      ?s <${RDFS}label> ?sl .
      ?o <${RDFS}label> ?ol .
      FILTER(STRSTARTS(STR(?p), "${BELLBIRD}"))
    }
  }`;

const TERM_SQL = `
  SELECT ?iri ?pref ?definition WHERE {
    GRAPH <${MAIN_GRAPH}> {
      ?iri <${SKOS}prefLabel> ?pref .
      OPTIONAL { ?iri <${SKOS}definition> ?definition }
    }
  }`;

const value = (binding, name) => binding.get(name)?.value;
const rows = (store, sparql) => store.query(sparql);

/**
 * The whole fixture, read once per file and reshaped in JS.
 *
 * Every lookup below filters this in memory rather than interpolating the
 * model's own string into a SPARQL query — a model argument is untrusted text,
 * and the harness has no business hand-escaping it into a query language.
 */
const snapshots = new Map();
async function snapshot(ttlPath) {
  if (!snapshots.has(ttlPath)) {
    const store = await fixtureStore(ttlPath);
    const byIri = new Map();
    for (const binding of rows(store, ALL_SQL)) {
      const iri = value(binding, "iri");
      // Instance data only. The TBox (classes, connector and property
      // definitions) carries labels too, and a model asking "what is
      // MarketMan" should not get the definition of the Component class back
      // as a search hit.
      if (!iri.startsWith(BELLBIRD)) continue;
      byIri.set(iri, {
        iri,
        label: value(binding, "label"),
        kind: value(binding, "type"),
        description: value(binding, "comment") ?? null,
        relations: [],
      });
    }
    for (const binding of rows(store, EDGE_SQL)) {
      const [s, p, o] = ["s", "p", "o"].map((n) => value(binding, n));
      byIri.get(s)?.relations.push({ direction: "out", connector: p, other: o });
      byIri.get(o)?.relations.push({ direction: "in", connector: p, other: s });
    }
    const terms = rows(store, TERM_SQL).map((binding) => ({
      iri: value(binding, "iri"),
      prefLabel: value(binding, "pref"),
      definition: value(binding, "definition") ?? null,
    }));
    // The wiki lives beside the graph, not in it: same fixtures directory,
    // same regeneration by gen.mjs, same reason (drift.detect and
    // insights.suggest both fetch pages).
    const pages = JSON.parse(
      await readFile(path.join(path.dirname(ttlPath), "wiki.json"), "utf8"),
    );
    snapshots.set(ttlPath, { byIri, terms, pages });
  }
  return snapshots.get(ttlPath);
}

const contains = (haystack, needle) =>
  (haystack ?? "").toLowerCase().includes(needle.toLowerCase());

/** A relation rendered for a model: the connector's local name and the other end's label. */
const relationOut = (byIri, rel) => ({
  direction: rel.direction,
  connector: rel.connector.slice(BELLBIRD.length),
  iri: rel.other,
  label: byIri.get(rel.other)?.label ?? rel.other,
});

const entityOut = (byIri, entity) => ({
  iri: entity.iri,
  label: entity.label,
  kind: entity.kind,
  description: entity.description,
  relations: entity.relations.map((rel) => relationOut(byIri, rel)),
});

/** Breadth-first walk out from one IRI, at most `hops` deep, each node once. */
function walk(byIri, iri, hops, connector) {
  const seen = new Set([iri]);
  let frontier = [iri];
  const found = [];
  for (let hop = 1; hop <= hops; hop += 1) {
    const next = [];
    for (const at of frontier) {
      const onward = (byIri.get(at)?.relations ?? []).filter(
        (rel) =>
          !seen.has(rel.other) &&
          (connector === undefined || rel.connector.endsWith(connector)),
      );
      for (const rel of onward) {
        seen.add(rel.other);
        next.push(rel.other);
        found.push({ ...relationOut(byIri, rel), from: at, hop });
      }
    }
    frontier = next;
  }
  return found;
}

/**
 * The tools a prompt may declare, keyed exactly as the registry keys them.
 *
 * `schema` is the registry's `inputSchema` shape; a call whose arguments do not
 * parse against it is what the `tool_args_valid` check catches. `run` answers
 * from the fixture snapshot and returns a plain JS value; the loop serialises it.
 */
export const FIXTURE_TOOLS = {
  search: {
    description:
      "Keyword search over entity labels, relation rationales, glossary\n" +
      "terms and wiki paragraphs. Exact words only, no semantic matching:\n" +
      "if a query returns nothing, try the house word for the thing.\n" +
      "Returns typed hits with IRIs. Start here when you don't know an IRI.",
    schema: z.object({ query: z.string().min(1) }),
    // Entities AND wiki pages, as the registry's description promises: drift
    // and insights both search for a page they cannot name the path of.
    run: async ({ query }, { byIri, pages }) => [
      ...[...byIri.values()]
        .filter((e) => contains(e.label, query) || contains(e.description, query))
        .slice(0, 15)
        .map((e) => ({
          type: "entity",
          iri: e.iri,
          label: e.label,
          kind: e.kind,
          description: e.description,
        })),
      ...pages
        .filter((p) => contains(p.title, query) || contains(p.body, query))
        .slice(0, 5)
        .map((p) => ({ type: "wiki_page", path: p.path, title: p.title })),
    ],
  },

  get_entity: {
    description:
      "One entity by IRI: label, kind, description, typed relations\n" +
      "(each with its rationale where recorded), glossary terms, wiki link.",
    schema: z.object({ iri: z.string().min(1) }),
    run: async ({ iri }, { byIri }) => {
      const entity = byIri.get(iri);
      return entity === undefined ? `No entity at '${iri}'.` : entityOut(byIri, entity);
    },
  },

  neighborhood: {
    description:
      'Entities within N hops of an IRI, optionally filtered by\nconnector type. The programmatic "Search Around".',
    schema: z.object({
      iri: z.string().min(1),
      hops: z.number().int().min(1).max(2),
      connector: z.string().optional(),
    }),
    run: async ({ iri, hops, connector }, { byIri }) =>
      byIri.has(iri)
        ? { iri, hops, neighbours: walk(byIri, iri, hops, connector) }
        : `No entity at '${iri}'.`,
  },

  get_wiki_page: {
    description: "One wiki page by path: markdown body + frontmatter.",
    schema: z.object({ path: z.string().min(1) }),
    run: async ({ path: wikiPath }, { pages }) =>
      pages.find((page) => page.path === wikiPath) ?? `No wiki page at '${wikiPath}'.`,
  },

  glossary_lookup: {
    description:
      "What a term means here: skos:prefLabel, definition, alt labels,\n" +
      "broader/narrower terms, and the entities it describes.",
    schema: z.object({ term: z.string().min(1) }),
    run: async ({ term }, { terms }) => {
      const found = terms.find((t) => contains(t.prefLabel, term));
      return found ?? `No glossary term '${term}'.`;
    },
  },

  list_axioms: {
    description:
      "The stored axiom registry (checks, derivations, vocabulary),\n" +
      "optionally filtered by kind/enabled. Each derivation axiom carries its\n" +
      "rule body text.",
    schema: z.object({
      kind: z.enum(["check", "derivation", "vocabulary"]).optional(),
      enabled: z.boolean().optional(),
    }),
    // The axiom registry lives in Postgres, not in the graph, so the fixture
    // holds none. Saying so is the honest answer for this graph; inventing
    // axioms would grade the model against rules the app never stored.
    run: async () => ({
      axioms: [],
      note: "This graph has no stored axioms.",
    }),
  },
};

/**
 * name → zod schema, for `tool_args_valid`. Attached to a transcript by whoever
 * produced it, so the check grades against the schema the registry declares
 * rather than against whatever the driver happened to advertise.
 */
export const TOOL_SCHEMAS = Object.fromEntries(
  Object.entries(FIXTURE_TOOLS).map(([name, def]) => [name, def.schema]),
);

/** The tool set for one prompt's declared names, in the loop's shape. */
export async function fixtureTools(names, ttlPath = FIXTURE_GRAPH) {
  const snap = await snapshot(ttlPath);
  return Object.fromEntries(
    names.map((name) => {
      const def = FIXTURE_TOOLS[name];
      if (def === undefined) {
        throw new Error(
          `evals: prompt declares tool '${name}', which the fixture tools do not implement ` +
            `(prompts/evals/lib/tools.mjs). Implement it or the case grades a tool that cannot answer.`,
        );
      }
      return [
        name,
        {
          description: def.description,
          schema: def.schema,
          jsonSchema: z.toJSONSchema(def.schema),
          execute: async (args) => {
            const parsed = def.schema.safeParse(args);
            // A rejected call is an ANSWER, not a crash: the model sees why and
            // may correct itself, and the transcript still records the bad
            // arguments for `tool_args_valid` to grade.
            if (!parsed.success) {
              return `Invalid arguments for '${name}': ${parsed.error.issues
                .map((i) => `${i.path.join(".")} ${i.message}`)
                .join("; ")}`;
            }
            return forModel(await def.run(parsed.data, snap));
          },
        },
      ];
    }),
  );
}
