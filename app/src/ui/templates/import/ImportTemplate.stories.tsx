import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import type { ImportQueueItem } from "@/lib/schemas/import";

import { ImportTemplate } from "./ImportTemplate";
import { GATE_REASONS } from "../permissions";

// Bellbird ingest sources — mirrors integrations.json's ingestSources slice.
const SOURCES = [
  { name: "Vanta", monogram: "Va", color: "#7C3AED" },
  { name: "Square POS", monogram: "Sq", color: "#4A4A55" },
  { name: "Workday", monogram: "Wd", color: "#0875E1" },
  { name: "Xero", monogram: "Xe", color: "#13B5EA" },
  { name: "Deputy", monogram: "De", color: "#F97316" },
  { name: "MarketMan", monogram: "MM", color: "#16A34A" },
];

const ITEMS: ImportQueueItem[] = [
  {
    proposalId: "menu",
    seq: 0,
    filename: "supplier-price-list.xlsx",
    entity: "Bidfood supplier portal",
    kind: "Component",
    tag: "ADD",
    note: "New supplier portal referenced by the price-list workbook.",
    quote: "Bidfood           portal.bidfood.com.au",
    confidence: 0.92,
    status: "pending",
  },
  {
    proposalId: "menu",
    seq: 1,
    filename: "supplier-price-list.xlsx",
    entity: "Par level",
    kind: "Term",
    tag: "MOD",
    note: "Definition conflicts with the current glossary entry.",
    quote: "par = 1.5x average weekly usage, not fixed counts",
    confidence: 0.61,
    status: "pending",
  },
];

const meta = {
  title: "Templates/ImportTemplate",
  component: ImportTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <ToastProvider>
        <Story />
      </ToastProvider>
    ),
  ],
  args: { sources: SOURCES, items: ITEMS, onReviewChange: fn() },
} satisfies Meta<typeof ImportTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("2 staged changes")).toBeInTheDocument();
    await expect(canvas.getByText("Bidfood supplier portal")).toBeInTheDocument();
    await expect(
      canvas.getByText(/par = 1\.5x average weekly usage/),
    ).toBeInTheDocument();
  },
};

export const ApproveHighConfidence: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Approve all ≥90%/ }));
    await waitFor(() => {
      expect(args.onReviewChange).toHaveBeenCalledWith("menu", 0, "accepted");
    });
    // The 61%-confidence item is below the bulk threshold — untouched.
    expect(args.onReviewChange).not.toHaveBeenCalledWith(
      "menu",
      1,
      "accepted",
      undefined,
    );
  },
};

export const ConnectorScanIsHonest: Story = {
  play: async ({ canvas, userEvent }) => {
    // Vanta is preselected, but connector scan execution is backlog (.SPEC.md §10) —
    // scanning says so plainly rather than fabricating staged changes.
    await userEvent.click(canvas.getByRole("button", { name: /Scan for changes/ }));
    await waitFor(() =>
      expect(canvas.getByText(/can’t scan Vanta for changes yet/)).toBeInTheDocument(),
    );
  },
};

/**
 * Real (non-demo) md/txt uploads — every `IngestStatus` `UploadRow` branches on,
 * plus the done+proposalId / done+no-proposalId / failed+error split.
 */
export const RealUploads: Story = {
  args: {
    uploads: [
      { id: "u-1", filename: "roster.md", status: "pending" },
      { id: "u-2", filename: "menu-notes.txt", status: "extracting" },
      {
        id: "u-3",
        filename: "supplier-terms.md",
        status: "done",
        proposalId: "menu",
      },
      // done with no proposalId yet — the link is conditional on both.
      { id: "u-4", filename: "empty-extract.txt", status: "done" },
      {
        id: "u-5",
        filename: "scan.pdf",
        status: "failed",
        error: "unsupported encoding",
      },
      { id: "u-6", filename: "photo.png", status: "unsupported-format-yet" },
    ],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Queued…")).toBeInTheDocument();
    await expect(canvas.getByText("Extracting…")).toBeInTheDocument();
    await expect(canvas.getAllByText("Done")).toHaveLength(2);
    await expect(canvas.getByText(/Failed.*unsupported encoding/)).toBeInTheDocument();
    await expect(canvas.getByText("Not supported yet")).toBeInTheDocument();
  },
};

export const EmptyQueue: Story = {
  args: { items: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Nothing awaiting review")).toBeInTheDocument();
  },
};

/** A READER: below `stage` — the format panel and file upload are visible, disabled,
 * and name who to ask. Accept/Reject stay live-shaped since this fixture has no
 * `merge` gate; the Steward-only tier is covered separately below. */
export const GatedForReader: Story = {
  args: { gates: { stage: GATE_REASONS.stage } },
  play: async ({ canvas }) => {
    // The format panel replaced the clickable dropzone (22402cc); it is inert
    // and gated, same as the unit test asserts.
    const dropzone = canvas.getByText(/not supported yet/).closest("[aria-disabled]");
    await expect(dropzone).toHaveAttribute("aria-disabled", "true");
    // The dropzone AND every pending/failed upload row each render their own
    // PermissionNote off the same `stage` reason (per-row `stageGate`) — a
    // Reader sees the sentence more than once, not zero times.
    expect(canvas.getAllByText(GATE_REASONS.stage).length).toBeGreaterThan(0);
  },
};

/** A CONTRIBUTOR: may stage via upload, but Accept/Reject and the bulk-approve
 * are `graph:merge` — visible, disabled, Steward-and-up. */
export const GatedForContributor: Story = {
  args: { gates: { merge: GATE_REASONS.merge } },
  play: async ({ canvas }) => {
    const accept = canvas.getAllByRole("button", { name: "Accept" })[0];
    await expect(accept).toHaveAttribute("aria-disabled", "true");
    await expect(
      canvas.getByRole("button", { name: /Approve all ≥90%/ }),
    ).toHaveAttribute("aria-disabled", "true");
    await expect(canvas.getAllByText(GATE_REASONS.merge).length).toBeGreaterThan(0);
  },
};
