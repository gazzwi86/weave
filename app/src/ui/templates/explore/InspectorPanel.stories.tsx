import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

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
    onClose: fn(),
    onSelectOther: fn(),
    onAddRelationship: fn(),
    onDraftTerm: fn(),
  },
} satisfies Meta<typeof InspectorPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithCustomProperties: Story = {
  play: async ({ canvas }) => {
    // Custom-property rows render after the intrinsic ones, keyed by the
    // type's PropertyDef labels; a boolean renders as Yes/No.
    await expect(canvas.getByText("Data classification")).toBeInTheDocument();
    await expect(canvas.getByText("restricted")).toBeInTheDocument();
    await expect(canvas.getByText("Contains PII")).toBeInTheDocument();
    await expect(canvas.getByText("Yes")).toBeInTheDocument();
  },
};
