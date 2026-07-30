import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { ImportTemplate } from "./ImportTemplate";

// Bellbird ingest sources — mirrors integrations.json's ingestSources slice.
const SOURCES = [
  { name: "Vanta", monogram: "Va", color: "#7C3AED" },
  { name: "Square POS", monogram: "Sq", color: "#4A4A55" },
  { name: "Workday", monogram: "Wd", color: "#0875E1" },
  { name: "Xero", monogram: "Xe", color: "#13B5EA" },
  { name: "Deputy", monogram: "De", color: "#F97316" },
  { name: "MarketMan", monogram: "MM", color: "#16A34A" },
];

const PROPOSALS = [
  { id: "menu", name: "Menu refresh Q3" },
  { id: "loyalty", name: "Loyalty tier rework" },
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
  args: { sources: SOURCES, proposals: PROPOSALS },
} satisfies Meta<typeof ImportTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    // The staged-count pill is derived from the queue.
    await expect(canvas.getByText("11 staged changes")).toBeInTheDocument();
    // Selecting a card swaps the evidence pane to its source passage.
    await userEvent.click(
      canvas.getByRole("button", { name: /Update: Par level definition/ }),
    );
    await expect(canvas.getByText(/Sheet “Notes” · cell A3/)).toBeInTheDocument();
    // Approve-all-≥90% approves the eight green-bar items.
    await userEvent.click(canvas.getByRole("button", { name: /Approve all ≥90%/ }));
    await expect(canvas.getByText("8 approved")).toBeInTheDocument();
  },
};

export const AddApprovedToProposal: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Approve all ≥90%/ }));
    await userEvent.click(
      canvas.getByRole("button", { name: "Add approved to proposal" }),
    );
    // Approved cards leave the queue; the counts re-derive.
    await expect(canvas.getByText("3 staged changes")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        canvas.getByText(/8 approved changes added to “Menu refresh Q3”/),
      ).toBeInTheDocument(),
    );
  },
};

export const ConnectorScan: Story = {
  play: async ({ canvas, userEvent }) => {
    // Vanta is preselected and has pending changes — scanning stages them.
    await userEvent.click(canvas.getByRole("button", { name: /Scan for changes/ }));
    await expect(canvas.getByText("14 staged changes")).toBeInTheDocument();
    await expect(canvas.getAllByText(/via Vanta connector/)).toHaveLength(3);
    // Other systems scan clean.
    await userEvent.click(canvas.getByRole("button", { name: /Square POS/ }));
    await userEvent.click(canvas.getByRole("button", { name: /Scan for changes/ }));
    await waitFor(() =>
      expect(
        canvas.getByText(/Scanned Square POS — no model changes/),
      ).toBeInTheDocument(),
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
    // Only the done-with-proposalId row links out.
    await expect(canvas.getAllByRole("link", { name: "Review proposal" })).toHaveLength(
      1,
    );
  },
};

export const EmptyQueue: Story = {
  args: { queue: [] },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText("All reviewed")).toBeInTheDocument();
    // The unsupported-format file row can be dismissed.
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    await expect(canvas.queryByText("menu-photos.zip")).not.toBeInTheDocument();
    // Add-to-proposal with nothing approved is a friendly error, not a crash.
    await userEvent.click(
      canvas.getByRole("button", { name: "Add approved to proposal" }),
    );
    await waitFor(() =>
      expect(canvas.getByText(/Nothing approved yet/)).toBeInTheDocument(),
    );
  },
};
