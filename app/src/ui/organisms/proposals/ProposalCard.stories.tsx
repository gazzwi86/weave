import { useState } from "react";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import proposalsJson from "@seed/data/proposals.json";

import { ProposalCard, type Proposal } from "./ProposalCard";

/* Bellbird fixture — src/data/proposals.json (the mock's PROPOSALS). */
const PROPOSALS = proposalsJson.proposals as unknown as readonly Proposal[];
const [MENU, LOYALTY, SUPPLIER] = PROPOSALS;

const meta = {
  title: "Organisms/ProposalCard",
  component: ProposalCard,
  args: { proposal: MENU, onOpen: fn() },
} satisfies Meta<typeof ProposalCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Open proposal: owner avatar, open pill, +/~/− counts, 4/12 review meter. */
export const Open: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Menu refresh Q3")).toBeVisible();
    await expect(canvas.getByText("open")).toBeVisible();
    await expect(canvas.getByText("+6")).toBeVisible();
    await expect(canvas.getByText("~5")).toBeVisible();
    await expect(canvas.getByText("−1")).toBeVisible();
    await expect(canvas.getByText("4/12 reviewed")).toBeVisible();
    await expect(canvas.getByRole("progressbar")).toHaveAccessibleName(
      "4/12 reviewed",
    );
    await expect(canvas.getByText("opened Jul 21")).toBeVisible();
  },
};

/** Draft proposal: warn pill, ¶ wiki-page chip, no review meter. */
export const Draft: Story = {
  args: { proposal: LOYALTY },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("draft")).toBeVisible();
    await expect(canvas.getByText("¶1")).toBeVisible();
    expect(canvas.queryByRole("progressbar")).toBeNull();
  },
};

/** Merged proposal: success pill and the merged date instead of opened. */
export const Merged: Story = {
  args: { proposal: SUPPLIER },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("merged")).toBeVisible();
    await expect(canvas.getByText("merged Jul 18")).toBeVisible();
    expect(canvas.queryByRole("progressbar")).toBeNull();
  },
};

/** Clicking the head reports the proposal id. */
export const OpenInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await expect(args.onOpen).toHaveBeenCalledWith("menu");
  },
};

/** Expanded card — accent border, `children` detail slot, toggle via head. */
function ExpandableDemo({ onOpen }: Readonly<{ onOpen?: (id: string) => void }>) {
  const [openId, setOpenId] = useState<string | null>("menu");
  return (
    <div>
      {PROPOSALS.map((p) => (
        <ProposalCard
          key={p.id}
          proposal={p}
          open={openId === p.id}
          onOpen={(id) => {
            setOpenId((cur) => (cur === id ? null : id));
            onOpen?.(id);
          }}
        >
          <div className="border-t border-border-soft px-[15px] py-[13px] text-md text-text-muted">
            {p.intent}
          </div>
        </ProposalCard>
      ))}
    </div>
  );
}

export const ProposalList: StoryObj<typeof ExpandableDemo> = {
  render: () => <ExpandableDemo />,
  play: async ({ canvas, userEvent }) => {
    // "menu" starts expanded — its intent is visible.
    await expect(canvas.getByText(/Winter menu changes/)).toBeVisible();
    // Opening another card collapses is the container's choice; toggle works.
    await userEvent.click(canvas.getByRole("button", { name: /Loyalty tier rework/ }));
    await expect(canvas.getByText(/Split loyalty into bronze/)).toBeVisible();
  },
};
