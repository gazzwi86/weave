import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, within } from "storybook/test";

import { InspectorPanel } from "./InspectorPanel";
import type { ExploreKindMeta, ExploreNode } from "./types";

const FIELD_KIND: ExploreKindMeta = {
  label: "Field",
  stratum: "data",
  color: "#84CC16",
  shape: "tag",
  description: "A single named column or attribute.",
  properties: [
    {
      key: "classification",
      label: "Data classification",
      kind: "enum",
      required: true,
      options: ["public", "internal", "confidential", "restricted"],
    },
    { key: "pii", label: "Contains PII", kind: "boolean", required: false },
  ],
};

const NODE: ExploreNode = {
  id: "fld-pan",
  kind: "field",
  name: "card_pan",
  x: 0,
  y: 0,
  iri: "bellbird:field/card-pan",
  status: "published",
  updated: "Yesterday",
  updatedBy: "Matty Young",
  domain: "Front of House",
  values: { classification: "restricted", pii: "true" },
};

const meta = {
  title: "Templates/Explore/InspectorPanel",
  component: InspectorPanel,
  args: {
    node: NODE,
    kind: FIELD_KIND,
    stratumLabel: "Data",
    relations: [],
    linkTypes: [],
    onSearchAround: fn(),
    onClearSearchAround: fn(),
    onClose: fn(),
    onSelectOther: fn(),
    onAddRelationship: fn(),
    onDraftTerm: fn(),
  },
} satisfies Meta<typeof InspectorPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithCustomProperties: Story = {
  args: {},
  play: async ({ canvas }) => {
    // Custom-property rows render after the intrinsic ones, keyed by the
    // type's PropertyDef labels; a boolean renders as Yes/No.
    await expect(canvas.getByText("Data classification")).toBeInTheDocument();
    await expect(canvas.getByText("restricted")).toBeInTheDocument();
    await expect(canvas.getByText("Contains PII")).toBeInTheDocument();
    await expect(canvas.getByText("Yes")).toBeInTheDocument();
  },
};

/** §5's core pivot gesture: expand the focus node's neighbours by link type. */
export const SearchAround: Story = {
  args: {
    relations: [
      {
        direction: "in",
        connectorLabel: "Manages",
        otherId: "cmp-square",
        otherName: "Square POS",
      },
    ],
    linkTypes: [
      { connector: "manages", label: "Manages", count: 2 },
      { connector: "influences", label: "Influences", count: 3 },
    ],
  },
  play: async ({ args, canvas, userEvent }) => {
    const group = canvas.getByRole("group", { name: "Expand neighbours by link type" });
    await userEvent.click(within(group).getByRole("button", { name: /Influences/ }));
    await expect(args.onSearchAround).toHaveBeenCalledWith("influences");
  },
};

/** Once expanded, the panel says what is lit and offers the way back. */
export const SearchAroundActive: Story = {
  args: {
    linkTypes: [{ connector: "manages", label: "Manages", count: 2 }],
    searchAroundSummary: "7 lit · Manages, Influences",
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("7 lit · Manages");
    await userEvent.click(canvas.getByRole("button", { name: "Clear" }));
    await expect(args.onClearSearchAround).toHaveBeenCalled();
  },
};
