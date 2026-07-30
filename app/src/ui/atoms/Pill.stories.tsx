import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Pill } from "./Pill";

const meta = {
  title: "Atoms/Pill",
  component: Pill,
} satisfies Meta<typeof Pill>;

export default meta;
type Story = StoryObj<typeof meta>;

/** `.pill` — tiny neutral count/label pill (dock rows, sidebar counts). */
export const Neutral: Story = { args: { children: "24" } };

export const Published: Story = { args: { variant: "published", children: "published" } };

/** Dashed border — AI-suggested, awaiting confirmation. */
export const Unconfirmed: Story = {
  args: { variant: "unconfirmed", children: "unconfirmed" },
};

export const Open: Story = { args: { variant: "open", children: "open" } };

export const Draft: Story = { args: { variant: "draft", children: "draft" } };

export const Merged: Story = { args: { variant: "merged", children: "merged" } };

export const AllVariants: Story = {
  args: { children: "pill" },
  render: () => (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <Pill>24</Pill>
      <Pill variant="published">published</Pill>
      <Pill variant="unconfirmed">unconfirmed</Pill>
      <Pill variant="open">open</Pill>
      <Pill variant="draft">draft</Pill>
      <Pill variant="merged">merged</Pill>
    </div>
  ),
};
