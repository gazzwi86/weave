import { useState } from "react";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import graphJson from "@seed/data/graph.json";
import type { IconName } from "@ui/atoms/Icon";

import { CommandPalette, type PaletteItem } from "./CommandPalette";

/* Bellbird fixture — the mock's PALETTE_ITEMS: pages + actions, plus every
   graph entity as a search-only row with its kind dot. */
const PAGES: readonly (readonly [IconName, string, string])[] = [
  ["home", "Overview", "Constitution"],
  ["graph", "Explore canvas", "Constitution"],
  ["tag", "Types", "Constitution"],
  ["table", "Entities", "Constitution"],
  ["sparkles", "Ask", "Constitution"],
  ["git", "Versions & changes", "Constitution"],
  ["book", "Glossary", "Constitution"],
  ["shield", "Governance — Rules", "Constitution"],
  ["bell", "Notifications", "Page"],
  ["gauge", "Activity — Overview", "Activity"],
  ["gear", "Settings — General", "Settings"],
];

const ACTIONS: readonly (readonly [IconName, string, string])[] = [
  ["git", "Start a change proposal", "Create"],
  ["book", "New term", "Create"],
  ["shield", "New rule", "Create"],
  ["upload", "Upload to Import", "Create"],
  ["user", "View sign-in screen", "Auth"],
];

const kinds = graphJson.kinds as Record<
  string,
  { label: string; color: string } | undefined
>;

const ITEMS: readonly PaletteItem[] = [
  ...PAGES.map(([icon, name, type]) => ({
    id: `page-${name}`,
    group: "Pages",
    name,
    type,
    icon,
  })),
  ...ACTIONS.map(([icon, name, type]) => ({
    id: `action-${name}`,
    group: "Actions",
    name,
    type,
    icon,
  })),
  ...graphJson.nodes.map((n) => ({
    id: n.id,
    group: "Entities",
    name: n.name,
    type: kinds[n.kind]?.label ?? n.kind,
    dotColor: kinds[n.kind]?.color,
    searchOnly: true,
  })),
];

/** Demo harness — a ⌘K trigger owning the `open` state. */
function PaletteDemo({ onSelect }: Readonly<{ onSelect?: (id: string) => void }>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="inline-flex h-8 items-center rounded-md border border-border-strong px-3 text-sm text-text-muted hover:text-text"
        onClick={() => setOpen(true)}
      >
        Search… ⌘K
      </button>
      <CommandPalette
        open={open}
        items={ITEMS}
        onSelect={(id) => onSelect?.(id)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const meta = {
  title: "Organisms/CommandPalette",
  component: PaletteDemo,
  args: { onSelect: fn() },
} satisfies Meta<typeof PaletteDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Blank query: Pages + Actions listed, search-only Entities hidden. */
export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Search/ }));
    const dialog = canvas.getByRole("dialog");
    await waitFor(() => expect(dialog).toBeVisible());
    const scoped = within(dialog);
    await expect(scoped.getByText("Explore canvas")).toBeVisible();
    await expect(scoped.getByText("Start a change proposal")).toBeVisible();
    // Entities are search-only — none shown until you type.
    expect(scoped.queryByText("PCI-DSS compliance")).toBeNull();
  },
};

/** Type-to-filter surfaces entities; ArrowDown + Enter opens the selection. */
export const TypeToFilterAndSelect: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Search/ }));
    const input = canvas.getByRole("combobox");
    await userEvent.type(input, "pci");
    const dialog = canvas.getByRole("dialog");
    await expect(within(dialog).getByText("PCI-DSS compliance")).toBeVisible();
    // First match is selected; Enter picks it.
    await userEvent.keyboard("{Enter}");
    await expect(args.onSelect).toHaveBeenCalledWith("con-pci");
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull());
  },
};

/** Arrow keys move the selection before Enter. */
export const ArrowKeyNavigation: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Search/ }));
    await waitFor(() => expect(canvas.getByRole("dialog")).toBeVisible());
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
    const selected = canvas
      .getAllByRole("option")
      .find((el) => el.getAttribute("aria-selected") === "true");
    expect(selected).toHaveTextContent("Explore canvas");
    await userEvent.keyboard("{Enter}");
    await expect(args.onSelect).toHaveBeenCalledWith("page-Explore canvas");
  },
};

/** No match: the empty-state row. */
export const EmptyState: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Search/ }));
    await userEvent.type(canvas.getByRole("combobox"), "zzzzzz");
    await expect(
      within(canvas.getByRole("dialog")).getByText(/Nothing matches/),
    ).toBeVisible();
  },
};

/** Esc closes without selecting. */
export const EscapeCloses: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Search/ }));
    await waitFor(() => expect(canvas.getByRole("dialog")).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull());
    await expect(args.onSelect).not.toHaveBeenCalled();
  },
};
