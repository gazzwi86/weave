import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";

import { TextInput } from "./TextInput";

const meta = {
  title: "Atoms/TextInput",
  component: TextInput,
} satisfies Meta<typeof TextInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { label: "Name", placeholder: "e.g. Card payment" },
};

export const WithHelper: Story = {
  args: {
    label: "Also known as",
    placeholder: "Type a synonym",
    helperText: "Synonyms (skos:altLabel) — search finds the term under any of them.",
  },
};

export const WithError: Story = {
  args: {
    label: "Definition",
    defaultValue: "",
    error: "A definition is required — it’s what grounds AI answers.",
  },
};

/** Typing updates the value; label is wired via htmlFor. */
export const TypeInteraction: Story = {
  args: { label: "Name" },
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole("textbox", { name: "Name" });
    await userEvent.type(input, "Flat white");
    await expect(input).toHaveValue("Flat white");
  },
};
