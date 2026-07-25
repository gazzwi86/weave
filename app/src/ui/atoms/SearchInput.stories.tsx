import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";

import { SearchInput } from "./SearchInput";

const meta = {
  title: "Atoms/SearchInput",
  component: SearchInput,
} satisfies Meta<typeof SearchInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { placeholder: "Search instances…" } };

export const Named: Story = {
  args: { placeholder: "Filter members…", "aria-label": "Filter members" },
};

/** Typing lands in the searchbox. */
export const TypeInteraction: Story = {
  args: { placeholder: "Search…" },
  play: async ({ canvas, userEvent }) => {
    const box = canvas.getByRole("searchbox", { name: "Search" });
    await userEvent.type(box, "loyalty");
    await expect(box).toHaveValue("loyalty");
  },
};
