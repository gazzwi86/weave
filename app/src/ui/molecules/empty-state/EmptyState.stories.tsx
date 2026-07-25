import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Button } from "@ui/atoms/Button";

import { EmptyState } from "./EmptyState";

const meta = {
  title: "Molecules/EmptyState",
  component: EmptyState,
  args: {
    children: "Clear a facet or the search to see entities again.",
  },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The assistant panel's empty thread — icon, bold title, explanation. */
export const Assistant: Story = {
  args: {
    icon: "sparkles",
    title: "Assistant authors the model with you",
    children:
      "It sees the page you're on, answers from the published model, and stages any change you approve onto a proposal — nothing commits directly.",
  },
};

/** With an action — a way out of the dead end. */
export const WithAction: Story = {
  args: {
    icon: "search",
    title: "Nothing matches",
    children: "No entity matches “oat milk sourcing”.",
    action: <Button variant="ghost">Clear filters</Button>,
  },
};

/** Message only. */
export const MessageOnly: Story = {};
