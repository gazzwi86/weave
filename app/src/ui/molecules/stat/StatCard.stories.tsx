import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { StatCard } from "./StatCard";

const meta = {
  title: "Molecules/StatCard",
  component: StatCard,
  args: {
    value: "18",
    label: "active rules (shapes)",
  },
} satisfies Meta<typeof StatCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Plain KPI with the mock's native `title` explainer. */
export const Default: Story = {
  args: {
    title:
      "A shape is one machine-checked rule — e.g. 'every dataset must carry a data classification'.",
  },
};

/** `.sv.bad` — violation red. */
export const Violations: Story = {
  args: { value: "3", label: "violations — block saves", accent: "bad" },
};

/** Warn amber (mock styles this inline). */
export const Warnings: Story = {
  args: { value: "7", label: "warnings — reported only", accent: "warn" },
};

/** `.sv.ok` — green. */
export const Ok: Story = {
  args: { value: "5", label: "proposals merged", accent: "ok" },
};

/** Sublabel fine print (the audit human·AI split). */
export const WithSublabel: Story = {
  args: {
    value: "61 · 87",
    label: "human · AI",
    sublabel: <span className="font-mono">(prov:Person / prov:SoftwareAgent)</span>,
  },
};
