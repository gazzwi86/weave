import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { Button } from "@ui/atoms/Button";

import { FilterBar } from "./FilterBar";
import type { FilterBarChip } from "./FilterBar";

const STRATA_CHIPS: FilterBarChip[] = [
  {
    id: "generics",
    label: "Generics",
    dotColor: "var(--color-stratum-generics)",
    active: true,
    count: 12,
  },
  {
    id: "triggers",
    label: "Triggers",
    dotColor: "var(--color-stratum-triggers)",
    active: true,
    count: 9,
  },
  {
    id: "technology",
    label: "Technology",
    dotColor: "var(--color-stratum-technology)",
    active: true,
    count: 14,
  },
  {
    id: "data",
    label: "Data",
    dotColor: "var(--color-stratum-data)",
    dimmed: true,
    count: 8,
  },
];

const meta = {
  title: "Molecules/FilterBar",
  component: FilterBar,
  args: {
    searchValue: "",
    onSearchChange: fn(),
    searchPlaceholder: "Search entities…",
    searchLabel: "Search entities",
    chips: STRATA_CHIPS,
    onChipToggle: fn(),
  },
} satisfies Meta<typeof FilterBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Entities screen bar: search, stratum facets (Data filtered out), sort hint. */
export const Facets: Story = {
  args: {
    children: <span className="text-md text-text-subtle">Sort: stratum</span>,
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Data/ }));
    await expect(args.onChipToggle).toHaveBeenCalledWith("data");
    await userEvent.type(canvas.getByRole("searchbox", { name: "Search entities" }), "e");
    await expect(args.onSearchChange).toHaveBeenCalledWith("e");
  },
};

/** Search only, with a trailing action (the Wiki screen shape). */
export const SearchOnly: Story = {
  args: {
    searchValue: "espresso",
    searchPlaceholder: "Search pages…",
    searchLabel: "Search pages",
    chips: [],
    children: <Button variant="ghost">New page</Button>,
  },
};
