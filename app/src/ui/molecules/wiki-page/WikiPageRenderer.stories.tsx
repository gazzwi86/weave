import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { WikiPageRenderer } from "./WikiPageRenderer";
import type { WikiBlock } from "./WikiPageRenderer";

/* "Par levels — why they exist" (capabilities/inventory/par-levels-rationale). */
const parLevelsBlocks: WikiBlock[] = [
  {
    kind: "paragraph",
    spans: [
      "A par level is the answer to one question, pre-computed while calm: ",
      {
        kind: "b",
        text: "“how much of this do we need on hand so that we neither run out nor throw out?”",
      },
      " Every stocked item carries one, and the ",
      {
        kind: "entity",
        id: "art-par",
        label: "PAR sheet",
        color: "var(--color-kind-dataasset)",
      },
      " is just those answers printed in walk order.",
    ],
  },
  {
    kind: "paragraph",
    spans: [
      "The mechanics: ",
      {
        kind: "entity",
        id: "cmp-marketman",
        label: "MarketMan",
        color: "var(--color-kind-system)",
      },
      " watches counts, and when something crosses its par, ",
      {
        kind: "entity",
        id: "ev-stock",
        label: "Stock below threshold",
        color: "var(--color-kind-event)",
      },
      " fires. The ",
      {
        kind: "wikilink",
        path: "domains/kitchen/prep-routines",
        label: "prep routines",
      },
      " run off the sheet before anything else.",
    ],
  },
  { kind: "heading", spans: ["How pars are set"] },
  {
    kind: "paragraph",
    spans: [
      "Base par = average daily usage × (lead time + one buffer day). High-perish items get pars set ",
      { kind: "i", text: "low on purpose" },
      " — an occasional Saturday sell-out of the mushroom mix is the system working, not failing.",
    ],
  },
];

/* Food Safety Manual §2 — extracted-statement annotation (mock `.wk-stmt`). */
const foodSafetyBlocks: WikiBlock[] = [
  { kind: "heading", spans: ["§2 Temperature control"] },
  {
    kind: "paragraph",
    spans: [
      "Cold storage holds at or below 5°C, frozen at or below −18°C, with readings at open and close as part of the PAR sheet round. ",
      {
        kind: "annotation",
        text: "Temperature logs must be retained for 12 months.",
        card: (
          <>
            <b
              style={{
                color: "var(--color-text)",
                display: "block",
                marginBottom: 3,
              }}
            >
              Extracted statement → TempLogRetentionShape
            </b>
            <span className="font-mono" style={{ fontSize: 11 }}>
              oa:Annotation · prov:wasQuotedFrom · Food Safety Manual v2 §2
            </span>
          </>
        ),
      },
      " Probe thermometers are calibrated monthly against a reference unit.",
    ],
  },
];

const meta = {
  title: "Molecules/WikiPageRenderer",
  component: WikiPageRenderer,
  args: {
    title: "Par levels — why they exist",
    blocks: parLevelsBlocks,
    onWikilink: fn(),
    onEntity: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 680, padding: 16 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof WikiPageRenderer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The par-levels rationale page: headings, prose, wikilinks, entity chips. */
export const ParLevelsPage: Story = {};

/** A governance page with a highlighted annotation span + hover card. */
export const WithAnnotation: Story = {
  args: {
    title: "Food Safety Manual v2",
    blocks: foodSafetyBlocks,
  },
};

/** Wikilink and entity chips report their targets. */
export const LinkInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("prep routines"));
    await expect(args.onWikilink).toHaveBeenCalledWith("domains/kitchen/prep-routines");
    await userEvent.click(canvas.getByText("MarketMan"));
    await expect(args.onEntity).toHaveBeenCalledWith("cmp-marketman");
  },
};

/** Keyboard focus reveals the annotation card (hover on pointer devices). */
export const AnnotationReveal: Story = {
  args: { title: undefined, blocks: foodSafetyBlocks },
  play: async ({ canvas }) => {
    const stmt = canvas.getByText(/Temperature logs must be retained/);
    stmt.focus();
    await expect(
      canvas.getByText(/Extracted statement → TempLogRetentionShape/),
    ).toBeVisible();
  },
};
