import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import graph from "@seed/data/graph.json";

import { LegendPanel } from "./LegendPanel";
import type { StratumMeta } from "./model";

// The BFF strata carry no colors — the caller assigns the stratum tokens.
const STRATA: Record<string, StratumMeta> = Object.fromEntries(
  Object.entries(graph.strata).map(([id, s]) => [
    id,
    { ...s, color: `var(--color-stratum-${id})` },
  ]),
);

const meta = {
  title: "Organisms/GraphCanvas/LegendPanel",
  component: LegendPanel,
  args: {
    strata: STRATA,
    kinds: graph.kinds,
    connectors: graph.connectors,
    nodes: graph.nodes,
    edges: graph.edges,
    hiddenKinds: [],
    hiddenConnectors: [],
    onToggleKind: fn(),
    onToggleConnector: fn(),
    onIsolateKind: fn(),
    onIsolateConnector: fn(),
    showEdgeLabels: true,
    onToggleEdgeLabels: fn(),
    inferredCount: 3,
    showInferred: false,
    onToggleInferred: fn(),
    propertyFilters: [],
    onAddPropertyFilter: fn(),
    onRemovePropertyFilter: fn(),
    resetVisible: false,
    onReset: fn(),
    meta: `${String(Object.keys(graph.kinds).length)} types · published ${graph.currentVersion}`,
    onZoomIn: fn(),
    onZoomOut: fn(),
    onZoomFit: fn(),
  },
} satisfies Meta<typeof LegendPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // Live counts derive from the node/edge arrays (43 entities, 60 edges).
    await expect(canvas.getByText("17 types · published v14")).toBeInTheDocument();
    // Click-to-toggle: a kind row and a connector row report their ids.
    await userEvent.click(canvas.getByRole("button", { name: /^Task/ }));
    await expect(args.onToggleKind).toHaveBeenCalledWith("task");
    await userEvent.click(canvas.getByRole("button", { name: /Serving/ }));
    await expect(args.onToggleConnector).toHaveBeenCalledWith("serving");
    // Zoom tools forward to the canvas.
    await userEvent.click(canvas.getByRole("button", { name: "Zoom in" }));
    await expect(args.onZoomIn).toHaveBeenCalled();
  },
};

export const WithActiveFilters: Story = {
  args: {
    hiddenKinds: ["component", "service"],
    hiddenConnectors: ["relates"],
    resetVisible: true,
    propertyFilters: [{ property: "steward", value: "Ben Melbourne" }],
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "reset" }));
    await expect(args.onReset).toHaveBeenCalled();
    // Off rows stay listed (grey-out, not hide) and read as un-pressed.
    await expect(
      canvas.getByRole("button", { name: /Component/, pressed: false }),
    ).toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: "Remove steward = Ben Melbourne" }),
    );
    await expect(args.onRemovePropertyFilter).toHaveBeenCalledWith(0);
  },
};

export const AddPropertyFilter: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Custom filter"));
    await userEvent.type(canvas.getByLabelText("Property"), "classification");
    await userEvent.type(canvas.getByLabelText("Value"), "restricted");
    await userEvent.click(canvas.getByRole("button", { name: "Add" }));
    await expect(args.onAddPropertyFilter).toHaveBeenCalledWith({
      property: "classification",
      value: "restricted",
    });
  },
};
