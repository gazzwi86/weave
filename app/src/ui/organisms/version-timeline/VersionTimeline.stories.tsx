import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { VersionTimeline, type PublishedVersion } from "./VersionTimeline";

/* Bellbird fixture — graph.json's versions enriched with the mock's release
   notes and the frozen v14 compliance snapshot (Versions page `.tl-card`s). */
const VERSIONS: readonly PublishedVersion[] = [
  {
    id: "v14",
    publishedAt: "2026-07-23 09:12",
    by: "Gareth Williams",
    latest: true,
    notes:
      "6 changes — Accrue loyalty points task and card_pan field added; End-of-day reconciliation re-scoped; PCI-DSS constraint tightened.",
    diffVs: "v13",
    compliance: [
      "Rules pass (SHACL) · 3 warnings",
      "OWL consistent",
      "Provenance recorded",
    ],
  },
  {
    id: "v13",
    publishedAt: "2026-07-12 15:40",
    by: "Matty Young",
    notes:
      "11 changes — Technology stratum mapped: Square POS, Loyalty platform, MarketMan and the AWS node landed with their serving links.",
    diffVs: "v12",
  },
  {
    id: "v12",
    publishedAt: "2026-07-08 10:05",
    by: "Jordan Barnard",
    notes:
      "5 changes — company constraints attached: PCI-DSS, Food safety 3.2.2A, AWS-only cloud, with influences edges to the layers below.",
    diffVs: "v11",
  },
];

const meta = {
  title: "Organisms/VersionTimeline",
  component: VersionTimeline,
  args: { versions: VERSIONS, onDiff: fn(), onViewOnCanvas: fn() },
} satisfies Meta<typeof VersionTimeline>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Bellbird published-versions rail: latest badge, notes, compliance chips. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("v14")).toBeVisible();
    await expect(canvas.getByText("latest")).toBeVisible();
    await expect(canvas.getByText(/Rules pass \(SHACL\)/)).toBeVisible();
    await expect(canvas.getByText(/2026-07-12 15:40 · Matty Young/)).toBeVisible();
    // Every version diffs against its predecessor.
    await expect(canvas.getByRole("button", { name: /Diff vs v13/ })).toBeVisible();
    await expect(canvas.getByRole("button", { name: /Diff vs v11/ })).toBeVisible();
  },
};

/** Diff and canvas callbacks carry the version id. */
export const Callbacks: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Diff vs v13/ }));
    await expect(args.onDiff).toHaveBeenCalledWith("v14");
    const [viewLatest] = canvas.getAllByRole("button", { name: /View on canvas/ });
    await userEvent.click(viewLatest);
    await expect(args.onViewOnCanvas).toHaveBeenCalledWith("v14");
  },
};

/** A version without a predecessor in the list shows no diff button. */
export const NoDiffTarget: Story = {
  args: {
    versions: [{ ...VERSIONS[2], diffVs: undefined }],
  },
  play: async ({ canvas }) => {
    expect(canvas.queryByRole("button", { name: /Diff vs/ })).toBeNull();
    await expect(canvas.getByRole("button", { name: /View on canvas/ })).toBeVisible();
  },
};
