import { useState } from "react";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { RuleRow } from "./RuleRow";
import type { RuleRowProps } from "./RuleRow";

/* Bellbird SHACL shapes (src/data/governance.json rules). */
type RuleData = Pick<
  RuleRowProps,
  | "id"
  | "message"
  | "constraint"
  | "target"
  | "targetColor"
  | "severity"
  | "targets"
  | "fails"
  | "note"
>;

const rules: RuleData[] = [
  {
    id: "DatasetClassificationShape",
    message:
      "Every dataset and field must carry a data classification — pick public, internal or restricted.",
    constraint: "sh:path bellbird:dataClassification · sh:minCount 1",
    target: "Dataset · Field",
    targetColor: "var(--color-stratum-data)",
    severity: "violation",
    targets: 17,
    note: "card_pan is classified restricted — in scope and passing.",
    fails: [
      {
        node: "ds-staff",
        focus: "bellbird:dataset/staff-records",
        path: "bellbird:dataClassification",
        value: "— (absent)",
        message:
          "Staff records has no data classification — it holds TFNs and bank details; classify it restricted.",
      },
    ],
  },
  {
    id: "AllergenMatrixShape",
    message: "Every menu item should link to the current allergen matrix.",
    constraint: "sh:path bellbird:allergenMatrix · sh:minCount 1",
    target: "Menu items",
    targetColor: "var(--color-stratum-data)",
    severity: "warning",
    targets: 24,
    fails: [
      {
        node: "dim-menu",
        focus: "bellbird:menu-item/banana-bread",
        path: "bellbird:allergenMatrix",
        value: "— (unlinked)",
        message: "Banana bread is not linked to the allergen matrix.",
      },
      {
        node: "dim-menu",
        focus: "bellbird:menu-item/chai-latte",
        path: "bellbird:allergenMatrix",
        value: "— (unlinked)",
        message: "Chai latte is not linked to the allergen matrix.",
      },
    ],
  },
  {
    id: "CardDataShape",
    message: "Card data fields must be masked or tokenised wherever stored or displayed.",
    constraint: 'sh:path bellbird:masking · sh:hasValue "tokenised"',
    target: "Field (PCI scope)",
    targetColor: "var(--color-stratum-data)",
    severity: "violation",
    targets: 1,
    note: "Passing — card_pan is tokenised inside Square’s certified scope.",
    fails: [],
  },
];

const firstRule = rules[0];

const meta = {
  title: "Molecules/RuleRow",
  component: RuleRow,
  args: {
    ...firstRule,
    expanded: false,
    onToggle: fn(),
    onFixWithAI: fn(),
    onOpenInstance: fn(),
    onEdit: fn(),
    onDelete: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 860 }} className="rounded-lg border border-border-soft">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RuleRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A failing violation shape, collapsed — red count, severity badge. */
export const Collapsed: Story = {};

/** Expanded: the sh:ValidationResult detail with fix and open-instance actions. */
export const ExpandedViolation: Story = { args: { expanded: true } };

/** Warning shapes gate nothing — amber severity, multiple results. */
export const ExpandedWarning: Story = {
  args: { ...rules[1], expanded: true },
};

/** A passing shape — "pass" count and the conforms detail. */
export const Conforms: Story = {
  args: { ...rules[2], expanded: true },
};

/** The whole rules list, one row expandable at a time (accordion). */
export const RulesList: Story = {
  render: function Render(args) {
    const [open, setOpen] = useState<string | null>("AllergenMatrixShape");
    return (
      <div>
        {rules.map((rule) => (
          <RuleRow
            key={rule.id}
            {...args}
            {...rule}
            expanded={open === rule.id}
            onToggle={() => {
              setOpen((prev) => (prev === rule.id ? null : rule.id));
            }}
          />
        ))}
      </div>
    );
  },
};

/** Toggling, fix-with-AI and open-instance callbacks. */
export const Interactions: Story = {
  args: { expanded: true },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fix with AI" }));
    await expect(args.onFixWithAI).toHaveBeenCalledWith(
      expect.objectContaining({ focus: "bellbird:dataset/staff-records" }),
    );
    await userEvent.click(canvas.getByRole("button", { name: "Open instance" }));
    await expect(args.onOpenInstance).toHaveBeenCalledWith("ds-staff");
    await userEvent.click(
      canvas.getByRole("button", { name: /DatasetClassificationShape.*violation/ }),
    );
    await expect(args.onToggle).toHaveBeenCalledTimes(1);
    await userEvent.click(
      canvas.getByRole("button", { name: "Edit DatasetClassificationShape" }),
    );
    await expect(args.onEdit).toHaveBeenCalledTimes(1);
    await expect(args.onToggle).toHaveBeenCalledTimes(1); // stopPropagation held
  },
};
