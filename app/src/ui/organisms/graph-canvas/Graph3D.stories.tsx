import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor } from "storybook/test";

import graph from "@seed/data/graph.json";

import { Graph3D } from "./Graph3D";
import type { StratumMeta } from "./model";

// Strata carry no colour in the BFF slice — assign the hue tokens (as the
// container does) so the 3D layers and the fallback chips read per stratum.
const strata: Record<string, StratumMeta> = Object.fromEntries(
  Object.entries(graph.strata).map(([id, s]) => [
    id,
    { ...s, color: `var(--color-stratum-${id})` },
  ]),
);

const meta = {
  title: "Organisms/Graph3D",
  component: Graph3D,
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
    strata,
    onSelect: fn(),
  },
} satisfies Meta<typeof Graph3D>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    // The view mounts regardless of WebGL availability (real scene or fallback).
    await waitFor(() => {
      expect(canvasElement.querySelector('[aria-label="3D strata view"]')).not.toBeNull();
    });
  },
};

/** The selected node scales up (~×1.8) and keeps its label sprite in-scene. */
export const Selected: Story = {
  args: { selectedId: "cmp-square" },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('[aria-label="3D strata view"]')).not.toBeNull();
    });
  },
};

/**
 * The six-solid semiotic vocabulary, one node per kind on its own shelf —
 * sphere (agents/moments), cube (work/facts/machines), cylinder (stores),
 * octa (decisions/facets), icosa (many-faceted wholes), tetra (pressure/atoms).
 */
export const SolidVocabulary: Story = {
  args: {
    nodes: Object.entries(graph.kinds).map(([kind, meta], index) => ({
      id: kind,
      kind,
      name: meta.label,
      x: 250 + (index % 6) * 150,
      y: 250 + Math.floor(index / 6) * 100,
    })),
    edges: [],
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('[aria-label="3D strata view"]')).not.toBeNull();
    });
  },
};
