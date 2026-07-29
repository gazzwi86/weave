import { useState } from "react";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ChangeRow } from "./ChangeRow";
import type { ChangeRowProps, ChangeRowTag } from "./ChangeRow";
import { ReviewProgress } from "./ReviewProgress";

/* Bellbird's "Menu refresh Q3" proposal changelog (src/data/proposals.json). */
const menuRefreshChanges: Omit<ChangeRowProps, "onReviewedChange">[] = [
  {
    entity: "Winter mushroom toastie",
    kind: "Dimension",
    tag: "ADD",
    note: "new Menu items row with allergen links",
    reviewed: true,
  },
  {
    entity: "Oat-milk hot chocolate",
    kind: "Dimension",
    tag: "ADD",
    note: "new menu item — dairy-free flag set",
    reviewed: true,
  },
  {
    entity: "Allergen matrix v3",
    kind: "Artefact",
    tag: "ADD",
    note: "replaces the v2 sheet",
    reviewed: true,
  },
  {
    entity: "Menu items",
    kind: "Dimension",
    tag: "MOD",
    note: "definition changed — allergen link now required",
    reviewed: true,
  },
  {
    entity: "Order handling",
    kind: "Sub-process",
    tag: "ADD",
    note: "groups the placed → served flow; owner set on this branch",
    reviewed: false,
  },
  {
    entity: "Prep food",
    kind: "Task",
    tag: "MOD",
    note: "new Serving link from MarketMan (par check)",
    reviewed: false,
  },
  {
    entity: "Winter menu — why these dishes",
    kind: "Wiki page",
    tag: "PAGE",
    note: "rationale page drafted alongside the menu change",
    reviewed: false,
  },
  {
    entity: "Old supplier fax flow",
    kind: "Task",
    tag: "DEL",
    note: "retired",
    reviewed: false,
  },
];

const meta = {
  title: "Molecules/ChangeRow",
  component: ChangeRow,
  args: { ...menuRefreshChanges[4], onReviewedChange: fn() },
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

/** One unreviewed ADD from the Menu refresh Q3 proposal. */
export const Unreviewed: Story = {};

/** Reviewed rows dim their entity and sentence. */
export const Reviewed: Story = { args: { ...menuRefreshChanges[0] } };

/** Merged proposals freeze the checkbox. */
export const MergedDisabled: Story = {
  args: { ...menuRefreshChanges[0], disabled: true },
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

/** The full changelog feeding a live ReviewProgress meter (counts derived). */
export const ChangelogWithProgress: Story = {
  render: function Render(args) {
    const [changes, setChanges] = useState(menuRefreshChanges);
    const reviewed = changes.filter((c) => c.reviewed).length;
    const setReviewedAt = (index: number, next: boolean) => {
      setChanges((prev) =>
        prev.map((c, j) => (j === index ? { ...c, reviewed: next } : c)),
      );
    };
    return (
      <div>
        <ReviewProgress reviewed={reviewed} total={changes.length} className="mb-2.5" />
        <div className="rounded-lg border border-border-soft">
          {changes.map((change, i) => (
            <ChangeRow
              key={change.entity}
              {...args}
              {...change}
              onReviewedChange={(next) => {
                setReviewedAt(i, next);
              }}
            />
          ))}
        </div>
      </div>
    );
  },
  play: async ({ canvas, userEvent }) => {
    const meter = canvas.getByRole("progressbar", { name: /reviewed/ });
    await expect(meter).toHaveAttribute("aria-valuenow", "50"); // 4 of 8
    await userEvent.click(
      canvas.getByRole("checkbox", { name: "Mark Order handling reviewed" }),
    );
    await expect(canvas.getByText("5/8 reviewed")).toBeInTheDocument();
    await expect(meter).toHaveAttribute("aria-valuenow", "63");
  },
};
