import { useState } from "react";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";

import { ChangeRow } from "./ChangeRow";
import type { ChangeRowProps, ChangeRowTag } from "./ChangeRow";
import { ReviewProgress, reviewCounts } from "./ReviewProgress";

/* Bellbird's "Menu refresh Q3" proposal changelog (seed/data/proposals.json). */
const menuRefreshChanges: ChangeRowProps[] = [
  {
    entity: "Winter mushroom toastie",
    kind: "Dimension",
    tag: "ADD",
    note: "new Menu items row with allergen links",
    status: "accepted",
  },
  {
    entity: "Oat-milk hot chocolate",
    kind: "Dimension",
    tag: "ADD",
    note: "new menu item — dairy-free flag set",
    status: "accepted",
  },
  {
    entity: "Allergen matrix v3",
    kind: "Artefact",
    tag: "ADD",
    note: "replaces the v2 sheet",
    status: "accepted",
  },
  {
    entity: "Menu items",
    kind: "Dimension",
    tag: "MOD",
    note: "definition changed — allergen link now required",
    status: "accepted",
  },
  {
    entity: "Order handling",
    kind: "Sub-process",
    tag: "ADD",
    note: "groups the placed → served flow; owner set on this branch",
    status: "pending",
  },
  {
    entity: "Prep food",
    kind: "Task",
    tag: "MOD",
    note: "new Serving link from MarketMan (par check)",
    status: "pending",
  },
  {
    entity: "Winter menu — why these dishes",
    kind: "Wiki page",
    tag: "PAGE",
    note: "rationale page drafted alongside the menu change",
    status: "pending",
  },
  {
    entity: "Old supplier fax flow",
    kind: "Task",
    tag: "DEL",
    note: "retired",
    status: "pending",
  },
];

const meta = {
  title: "Molecules/ChangeRow",
  component: ChangeRow,
  args: { ...menuRefreshChanges[4] },
  decorators: [
    (Story) => (
      <div style={{ width: 620 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ChangeRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One pending ADD from the Menu refresh Q3 proposal. */
export const Pending: Story = {};

/** Accepted rows dim their entity and sentence. */
export const Accepted: Story = { args: { ...menuRefreshChanges[0] } };

/** So do rejected ones — a decision either way takes the row out of the queue. */
export const Rejected: Story = {
  args: { ...menuRefreshChanges[0], status: "rejected" },
};

/** All four tags of the grammar — ADD / MOD / DEL / PAGE. */
export const TagVocabulary: Story = {
  render: (args) => (
    <div className="rounded-lg border border-border-soft">
      {(["ADD", "MOD", "DEL", "PAGE"] as ChangeRowTag[]).map((tag) => {
        const change = menuRefreshChanges.find((c) => c.tag === tag);
        return change ? <ChangeRow key={tag} {...args} {...change} /> : null;
      })}
    </div>
  ),
};

/**
 * The full changelog feeding a live ReviewProgress meter (counts derived). Accepting
 * and rejecting both advance it — the green run is what merges, the amber run is not.
 */
export const ChangelogWithProgress: Story = {
  render: function Render(args) {
    const [changes, setChanges] = useState(menuRefreshChanges);
    const decide = (index: number, status: "accepted" | "rejected") => {
      setChanges((prev) => prev.map((c, j) => (j === index ? { ...c, status } : c)));
    };
    return (
      <div>
        <ReviewProgress {...reviewCounts(changes)} className="mb-2.5" />
        <div className="rounded-lg border border-border-soft">
          {changes.map((change, i) => (
            <ChangeRow
              key={change.entity}
              {...args}
              {...change}
              onAccept={() => {
                decide(i, "accepted");
              }}
              onReject={() => {
                decide(i, "rejected");
              }}
            />
          ))}
        </div>
      </div>
    );
  },
  play: async ({ canvas, userEvent }) => {
    const meter = canvas.getByRole("progressbar", { name: /reviewed/ });
    await expect(meter).toHaveAttribute("aria-valuenow", "50"); // 4 accepted of 8
    await userEvent.click(canvas.getAllByRole("button", { name: "Reject" })[0]);
    await expect(canvas.getByText("5/8 reviewed")).toBeInTheDocument();
    await expect(meter).toHaveAttribute("aria-valuenow", "63");
  },
};
