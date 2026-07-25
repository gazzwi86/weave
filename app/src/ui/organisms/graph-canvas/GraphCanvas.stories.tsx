import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, waitFor } from "storybook/test";

import graph from "@seed/data/graph.json";

import { GraphCanvas } from "./GraphCanvas";

const meta = {
  title: "Organisms/GraphCanvas",
  component: GraphCanvas,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    nodes: graph.nodes,
    edges: graph.edges,
    kinds: graph.kinds,
    connectors: graph.connectors,
    termTips: {
      "cmp-square": "Defined as: Square POS — the till that rings every order up.",
      "fact-inv": "Defined as: Par level — the stock floor that triggers a reorder.",
    },
    onSelect: fn(),
    onBadgeClick: fn(),
    onNodeMove: fn(),
    onZoomChange: fn(),
  },
} satisfies Meta<typeof GraphCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // A plain click (under the 4px drag threshold) selects the node.
    await userEvent.click(await canvas.findByRole("button", { name: "Square POS" }));
    await expect(args.onSelect).toHaveBeenCalledWith("cmp-square");
  },
};

export const Filtered: Story = {
  args: {
    hiddenKinds: ["component", "service", "node", "func"],
    hiddenConnectors: ["relates"],
  },
  play: async ({ canvasElement }) => {
    // Grey-out, not hide: the filtered node is still in the DOM, just dimmed.
    const node = canvasElement.querySelector('[data-node-id="cmp-square"]');
    await expect(node).not.toBeNull();
    await expect(node).toHaveClass("gc-dim");
    const kept = canvasElement.querySelector('[data-node-id="dom-foh"]');
    await expect(kept).not.toHaveClass("gc-dim");
  },
};

export const Selected: Story = {
  args: { selectedId: "cmp-square" },
  play: async ({ canvasElement }) => {
    const node = canvasElement.querySelector('[data-node-id="cmp-square"]');
    await expect(node).toHaveClass("gc-selected");
  },
};

export const StratumFocus: Story = {
  args: { stratumFocus: "technology" },
  play: async ({ canvasElement }) => {
    // Other strata fade (str-dim), the focused stratum stays lit.
    await expect(
      canvasElement.querySelector('[data-node-id="dom-foh"]'),
    ).toHaveClass("gc-strdim");
    await expect(
      canvasElement.querySelector('[data-node-id="cmp-square"]'),
    ).not.toHaveClass("gc-strdim");
  },
};

export const DragMovesNode: Story = {
  play: async ({ args, canvas, canvasElement }) => {
    const handle = await canvas.findByRole("button", { name: "Square POS" });
    const before = canvasElement
      .querySelector('[data-node-id="cmp-square"]')
      ?.getAttribute("transform");
    fireEvent.pointerDown(handle, { clientX: 300, clientY: 300, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 345, clientY: 335, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 345, clientY: 335, pointerId: 1 });
    await waitFor(() => {
      expect(args.onNodeMove).toHaveBeenCalled();
    });
    const after = canvasElement
      .querySelector('[data-node-id="cmp-square"]')
      ?.getAttribute("transform");
    await expect(after).not.toBe(before);
    // A drag is not a click — selection must NOT have fired.
    await expect(args.onSelect).not.toHaveBeenCalled();
  },
};

export const Loading: Story = {
  args: { ready: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toBeInTheDocument();
    await expect(canvas.getByText("Laying out the graph…")).toBeInTheDocument();
  },
};
