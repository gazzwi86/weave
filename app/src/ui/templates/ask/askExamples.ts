import type { IconName } from "@ui/atoms/Icon";

/**
 * Worked examples for the Query surface. These are *starting points a person can
 * edit*, not canned answers: every one is executed for real by POST /api/v1/query
 * against the projected store, and each was checked to return rows against the
 * seeded Bellbird graph before being written down here.
 *
 * Two things every example must do, and the reason each is not optional:
 *  - **Full IRIs, not `bellbird:component/square-pos`.** A `/` is not legal in a
 *    SPARQL prefixed name's local part (it has to be escaped `\/`), so the shorter
 *    form is a parse error, not a shorthand.
 *  - **Wrap patterns in `GRAPH <urn:weave:graph:main>`.** A named graph is a branch
 *    (.SPEC.md §7) and the default graph is empty on purpose, so an unscoped
 *    `{ ?s ?p ?o }` silently returns nothing rather than reading across branches.
 */
export type AskExampleId = "select" | "unowned" | "ask" | "describe";

export interface AskExample {
  id: AskExampleId;
  /** Example chip label. */
  chipLabel: string;
  /** Chip dot hue. */
  dotColor: string;
  /** Saved-queries row label + icon. */
  savedLabel: string;
  savedIcon: IconName;
  question: string;
  sparql: string;
}

/** The published graph every example reads. A named graph is a branch (§7). */
export const MAIN_GRAPH = "urn:weave:graph:main";

/** Prefixes the result table folds long IRIs back down to, for legibility. */
export const IRI_PREFIXES: readonly (readonly [string, string])[] = [
  ["bellbird:", "https://ont.bellbird.coffee/"],
  ["weave:", "https://weave.io/ontology/"],
  ["rdfs:", "http://www.w3.org/2000/01/rdf-schema#"],
  ["rdf:", "http://www.w3.org/1999/02/22-rdf-syntax-ns#"],
  ["skos:", "http://www.w3.org/2004/02/skos/core#"],
];

const PROLOGUE = `PREFIX bellbird: <https://ont.bellbird.coffee/>
PREFIX weave: <https://weave.io/ontology/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>`;

export const ASK_EXAMPLES: readonly AskExample[] = [
  {
    id: "select",
    chipLabel: "SELECT · table",
    dotColor: "var(--color-accent)",
    savedLabel: "Processes served by Square POS",
    savedIcon: "table",
    question: "which processes does Square POS serve?",
    sparql: `${PROLOGUE}

SELECT ?rel ?target WHERE {
  GRAPH <${MAIN_GRAPH}> {
    <https://ont.bellbird.coffee/component/square-pos> ?rel ?node .
    ?node rdfs:label ?target .
    FILTER(?rel IN (bellbird:serving, bellbird:manages))
  }
}
ORDER BY ?rel`,
  },
  {
    id: "unowned",
    chipLabel: "SELECT · governance",
    dotColor: "var(--color-warn)",
    savedLabel: "Components with no owner",
    savedIcon: "shield",
    question: "which components has nobody claimed?",
    sparql: `${PROLOGUE}

SELECT ?component ?domain WHERE {
  GRAPH <${MAIN_GRAPH}> {
    ?c a weave:Component ;
       rdfs:label ?component ;
       weave:domain ?domain .
    FILTER NOT EXISTS { ?actor bellbird:owns ?c }
  }
}
ORDER BY ?component`,
  },
  {
    id: "ask",
    chipLabel: "ASK · boolean",
    dotColor: "var(--color-success)",
    savedLabel: "Does PCI-DSS reach anything?",
    savedIcon: "shield",
    question: "does the PCI-DSS driver influence anything in the model?",
    sparql: `${PROLOGUE}

ASK {
  GRAPH <${MAIN_GRAPH}> {
    <https://ont.bellbird.coffee/constraint/pci-dss-compliance>
      bellbird:influences ?anything .
  }
}`,
  },
  {
    id: "describe",
    chipLabel: "DESCRIBE · graph",
    dotColor: "var(--color-stratum-technology)",
    savedLabel: "Describe Square POS",
    savedIcon: "graph",
    question: "describe Square POS",
    // DESCRIBE has no WHERE to hang a GRAPH clause on, so the dataset is named
    // with FROM instead — which is what makes the branch graph the default one.
    sparql: `DESCRIBE <https://ont.bellbird.coffee/component/square-pos>
FROM <${MAIN_GRAPH}>`,
  },
];
