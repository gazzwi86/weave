/**
 * Canned reasoner output, lifted verbatim from refit-mock.html's `INFERENCES`.
 *
 * ponytail: the BFF has no reasoner slice yet — when `/api/v1/insights` lands,
 * this fixture moves into `src/data` and the container fetches it instead.
 * Step entity labels are the graph.json node names for the mock's node ids.
 */
export interface InsightStep {
  text: string;
  /** Graph node backing the step — the "open in Explore" jump. */
  entityId: string;
  entityLabel: string;
}

export interface Insight {
  claim: string;
  /** The inference pattern, shown as `⊨ how`. */
  how: string;
  /** Entity the materialised change would land on. */
  entity: string;
  steps: readonly InsightStep[];
}

export const REASONER_PROFILE = "OWL 2 RL";
export const LAST_RUN = { when: "today 07:58", seconds: 1.8 };

export const INSIGHTS: readonly Insight[] = [
  {
    claim: "Kitchen inherits the Food-safety constraint",
    how: "domain-level inheritance",
    entity: "Kitchen",
    steps: [
      {
        text: "Food safety 3.2.2A influences the Kitchen domain.",
        entityId: "con-food",
        entityLabel: "Food safety 3.2.2A",
      },
      {
        text: "Kitchen owns Prep food.",
        entityId: "dom-kitchen",
        entityLabel: "Kitchen",
      },
      {
        text: "A constraint on a domain applies to everything the domain owns (property chain: influences ∘ owns).",
        entityId: "task-food",
        entityLabel: "Prep food",
      },
    ],
  },
  {
    claim: "Make drink ultimately serves the Loyalty growth initiative",
    how: "serving ∘ influences chain",
    entity: "Make drink",
    steps: [
      {
        text: "Order placed flows to Accrue loyalty points.",
        entityId: "ev-order",
        entityLabel: "Order placed",
      },
      {
        text: "Accrue loyalty points realizes the Loyalty growth initiative.",
        entityId: "task-loyalty",
        entityLabel: "Accrue loyalty points",
      },
      {
        text: "Make drink follows Order placed through the Drink or food? gateway — the chain closes transitively.",
        entityId: "task-drink",
        entityLabel: "Make drink",
      },
    ],
  },
  {
    claim:
      "Square POS and Web ordering both realize Take payment — possible duplicate capability",
    how: "realization overlap",
    entity: "Square POS",
    steps: [
      {
        text: "Square POS exposes the Payments API.",
        entityId: "cmp-square",
        entityLabel: "Square POS",
      },
      {
        text: "Web ordering serves Order placed, which requires payment.",
        entityId: "cmp-web",
        entityLabel: "Web ordering",
      },
      {
        text: "Two components delivering the same function is flagged as a candidate duplicate — consider one owning Serving link.",
        entityId: "svc-pay",
        entityLabel: "Payments API",
      },
    ],
  },
  {
    claim: "Sales transactions contains PCI data",
    how: "classification propagation",
    entity: "Sales transactions",
    steps: [
      {
        text: "card_pan is classified restricted (PCI scope).",
        entityId: "fld-pan",
        entityLabel: "card_pan",
      },
      {
        text: "Sales transactions is composed of card_pan.",
        entityId: "fact-sales",
        entityLabel: "Sales transactions",
      },
      {
        text: "A dataset containing a restricted field is itself restricted (propagation over composed-of).",
        entityId: "con-pci",
        entityLabel: "PCI-DSS compliance",
      },
    ],
  },
  {
    claim: "End-of-day reconciliation depends transitively on 4 components",
    how: "transitive dependency closure",
    entity: "End-of-day reconciliation",
    steps: [
      {
        text: "Square POS, Xero and Snowflake serve End-of-day reconciliation directly.",
        entityId: "sub-eod",
        entityLabel: "End-of-day reconciliation",
      },
      {
        text: "Snowflake runs on AWS ap-southeast-2 — the dependency closes through it.",
        entityId: "cmp-snow",
        entityLabel: "Snowflake",
      },
      {
        text: "If any of the 4 fails, the reconciliation stalls: worth an owner and a fallback.",
        entityId: "node-aws",
        entityLabel: "AWS ap-southeast-2",
      },
    ],
  },
];
