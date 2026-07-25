import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { TextArea } from "./TextArea";

const meta = {
  title: "Atoms/TextArea",
  component: TextArea,
} satisfies Meta<typeof TextArea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    label: "Definition",
    placeholder: "Describe the rule in plain language…",
  },
};

export const WithHelper: Story = {
  args: {
    label: "Message",
    helperText: "Shown verbatim on every violation (sh:message).",
  },
};

export const WithError: Story = {
  args: {
    label: "Definition",
    error: "A definition is required — it’s what grounds AI answers.",
  },
};
