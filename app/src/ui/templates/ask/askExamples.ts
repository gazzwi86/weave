import type { IconName } from "@ui/atoms/Icon";

/**
 * Canned Ask examples — the mock's `Q_EXAMPLES`. There is no /api/v1 ask
 * endpoint in the BFF registry, so the questions, generated SPARQL and the
 * ASK boolean/timeout copy are canned here beside the template (the
 * workspaceNav pattern). The SELECT bindings and DESCRIBE neighborhood are
 * NOT canned — the route container derives them from the explore-graph
 * slice's edges, so every displayed number stays data-derived.
 */
export type AskExampleId = "select" | "ask" | "describe" | "timeout";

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

/** The graph node the SELECT/DESCRIBE examples pivot on. */
export const ASK_FOCUS_NODE_ID = "cmp-square";
/** Connectors the SELECT example filters to. */
export const ASK_SELECT_CONNECTORS: readonly string[] = ["serving", "manages"];
/** The ASK example's boolean result (canned — the BFF has no query engine). */
export const ASK_BOOLEAN = {
  answer: "Yes",
  constraintName: "PCI-DSS compliance",
  constraintNodeId: "con-pci",
  fieldRef: "card_pan",
};

export const ASK_EXAMPLES: readonly AskExample[] = [
  {
    id: "select",
    chipLabel: "SELECT · table",
    dotColor: "var(--color-accent)",
    savedLabel: "Processes served by Square POS",
    savedIcon: "table",
    question: "which processes does Square POS serve?",
    sparql: `PREFIX bellbird: <https://ont.bellbird.coffee/>

SELECT ?target ?rel WHERE {
  bellbird:component/square-pos ?rel ?target .
  FILTER(?rel IN (bellbird:serving, bellbird:manages))
}
ORDER BY ?rel`,
  },
  {
    id: "ask",
    chipLabel: "ASK · boolean",
    dotColor: "var(--color-success)",
    savedLabel: "Is card data PCI-covered?",
    savedIcon: "shield",
    question: "is every card-data path covered by PCI-DSS?",
    sparql: `PREFIX bellbird: <https://ont.bellbird.coffee/>

ASK {
  FILTER NOT EXISTS {
    ?x bellbird:handles bellbird:field/card-pan .
    FILTER NOT EXISTS {
      bellbird:constraint/pci-dss-compliance
        bellbird:influences ?x .
    }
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
    sparql: `PREFIX bellbird: <https://ont.bellbird.coffee/>

DESCRIBE bellbird:component/square-pos`,
  },
  {
    id: "timeout",
    chipLabel: "Simulate timeout",
    dotColor: "var(--color-danger)",
    savedLabel: "Everything joined to everything",
    savedIcon: "zap",
    question: "every sale with every loyalty event for every customer ever",
    sparql: `PREFIX bellbird: <https://ont.bellbird.coffee/>

SELECT * WHERE {
  ?s ?p ?o . ?o ?p2 ?o2 . ?o2 ?p3 ?o3 .
}  # unbounded three-hop join — this will not end well`,
  },
];
