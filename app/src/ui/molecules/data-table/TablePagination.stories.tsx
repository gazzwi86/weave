import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { TablePagination } from "./TablePagination";

const meta = {
  title: "Molecules/TablePagination",
  component: TablePagination,
  args: {
    total: 43,
    page: 1,
    pageSize: 20,
    onPageChange: fn(),
  },
} satisfies Meta<typeof TablePagination>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The mock's honest count — "Showing 1–20 of 43" + page buttons. */
export const FirstPage: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("Showing 1–20 of 43")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "1" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await userEvent.click(canvas.getByRole("button", { name: "2" }));
    await expect(args.onPageChange).toHaveBeenCalledWith(2);
  },
};

/** Last, short page — the summary never overstates. */
export const LastPage: Story = {
  args: { page: 3 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Showing 41–43 of 43")).toBeVisible();
  },
};

/** One page of results — no page buttons at all (as the mock renders). */
export const SinglePage: Story = {
  args: { total: 12 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Showing 1–12 of 12")).toBeVisible();
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

/** No rows — "Showing 0 of 0". */
export const Empty: Story = {
  args: { total: 0 },
};
