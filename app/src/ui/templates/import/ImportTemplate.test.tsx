import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// jsdom does not implement HTMLDialogElement.showModal/close — stub them so the
// reject modal's `useModalDialog` effect does not throw (RejectReasonModal.test.tsx
// stubs the same two for the same reason).
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
};

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import type { IngestDocument } from "@/lib/schemas/ingest";
import type { ImportQueueItem } from "@/lib/schemas/import";

import { ImportTemplate, type ImportTemplateProps } from "./ImportTemplate";

/**
 * ImportTemplate: connected-system scan (an honest no-op — connector
 * execution is backlog), a document dropzone, the AI-derived review queue
 * (approve-all-high-confidence, per-row accept/reject), and document history.
 * All three "over CRAP threshold" functions (ImportTemplate, UploadSection,
 * DocumentRow) render through the same tree, so one render covers all three.
 */

function renderImport(props: Partial<ImportTemplateProps> = {}) {
  return render(
    <ToastProvider>
      <ImportTemplate
        sources={[{ name: "Square", monogram: "Sq", color: "#000" }]}
        {...props}
      />
    </ToastProvider>,
  );
}

const item = (over: Partial<ImportQueueItem> = {}): ImportQueueItem => ({
  proposalId: "p-1",
  seq: 1,
  filename: "menu.md",
  entity: "Gift card ledger",
  kind: "dataset",
  tag: "ADD",
  note: "Balances by card.",
  confidence: 0.95,
  status: "pending",
  ...over,
});

const doc = (over: Partial<IngestDocument> = {}): IngestDocument => ({
  id: "doc-1",
  filename: "menu.md",
  format: "md",
  status: "done",
  error: null,
  proposalId: "p-1",
  createdAt: "2026-07-30T00:00:00Z",
  counts: { pending: 1, accepted: 2, rejected: 0 },
  ...over,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ImportTemplate", () => {
  it("shows the empty state when there is nothing to review", () => {
    renderImport();
    expect(screen.queryByText("Nothing awaiting review")).not.toBeNull();
  });

  it("shows the connect-key notice only when AI is disabled", () => {
    const { rerender } = renderImport({ aiDisabled: false });
    expect(screen.queryByText(/extract model changes from documents/)).toBeNull();
    rerender(
      <ToastProvider>
        <ImportTemplate
          sources={[{ name: "Square", monogram: "Sq", color: "#000" }]}
          aiDisabled
        />
      </ToastProvider>,
    );
    expect(screen.queryByText(/extract model changes from documents/)).not.toBeNull();
  });

  it("scanning a source is an honest no-op that toasts why, not a fabricated result", () => {
    renderImport();
    fireEvent.click(screen.getByText("Scan for changes"));
    expect(screen.queryByText(/Weave can’t scan Square for changes yet/)).not.toBeNull();
  });

  it("approve-all-≥90% accepts only the eligible rows and reports the count", () => {
    const onReviewChange = vi.fn();
    renderImport({
      items: [item({ seq: 1, confidence: 0.95 }), item({ seq: 2, confidence: 0.5 })],
      onReviewChange,
    });
    fireEvent.click(screen.getByTitle(/Bulk-approve everything/));
    expect(onReviewChange).toHaveBeenCalledTimes(1);
    expect(onReviewChange).toHaveBeenCalledWith("p-1", 1, "accepted");
    expect(screen.queryByText("1 changes ≥90% confidence approved.")).not.toBeNull();
  });

  it("approve-all-≥90% says so instead of no-oping silently when nothing qualifies", () => {
    const onReviewChange = vi.fn();
    renderImport({ items: [item({ confidence: 0.4 })], onReviewChange });
    fireEvent.click(screen.getByTitle(/Bulk-approve everything/));
    expect(onReviewChange).not.toHaveBeenCalled();
    expect(
      screen.queryByText("Everything ≥90% confidence is already approved."),
    ).not.toBeNull();
  });

  it("approve-all does nothing when there is no review handler (read-only view)", () => {
    renderImport({ items: [item()] });
    fireEvent.click(screen.getByTitle(/Bulk-approve everything/));
    expect(screen.queryByText(/confidence approved/)).toBeNull();
  });

  it("accepting one row calls onReviewChange with that row's proposal/seq", () => {
    const onReviewChange = vi.fn();
    renderImport({ items: [item()], onReviewChange });
    fireEvent.click(screen.getByText("Accept"));
    expect(onReviewChange).toHaveBeenCalledWith("p-1", 1, "accepted");
  });

  // Rejecting goes through `RejectReasonModal`, not `window.prompt` (2026-07-31) —
  // so the row's Reject button opens the dialog and the dialog's own Reject submits.
  // Both are named "Reject", which is why these reach for the dialog explicitly.
  const rejectFromRow = () => {
    fireEvent.click(screen.getAllByRole("button", { name: "Reject" })[0]);
  };
  // Two native <dialog>s are always mounted (RejectReasonModal + the Documents
  // tab's AddDocumentDrawer, closed-but-in-DOM per Drawer.tsx's comment) — name
  // the reject one explicitly rather than assume it's the only dialog role.
  const dialog = () =>
    within(screen.getByRole("dialog", { hidden: true, name: /^Reject / }));

  it("rejecting opens the reason modal and submits the trimmed reason", () => {
    const onReviewChange = vi.fn();
    renderImport({ items: [item()], onReviewChange });
    rejectFromRow();
    fireEvent.change(dialog().getByLabelText("Reason *"), {
      target: { value: "  Not real.  " },
    });
    fireEvent.click(dialog().getByRole("button", { name: "Reject" }));
    expect(onReviewChange).toHaveBeenCalledWith("p-1", 1, "rejected", "Not real.");
  });

  it("rejecting with a blank reason submits nothing — a reason is required", () => {
    const onReviewChange = vi.fn();
    renderImport({ items: [item()], onReviewChange });
    rejectFromRow();
    fireEvent.click(dialog().getByRole("button", { name: "Reject" }));
    expect(onReviewChange).not.toHaveBeenCalled();
    expect(dialog().getByText(/reason is required/)).toBeTruthy();
  });

  it("dismissing the reject modal (Cancel) submits nothing", () => {
    const onReviewChange = vi.fn();
    renderImport({ items: [item()], onReviewChange });
    rejectFromRow();
    fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));
    expect(onReviewChange).not.toHaveBeenCalled();
  });

  it("read-only items (no onReviewChange) render no Accept/Reject buttons", () => {
    renderImport({ items: [item()] });
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    // By ROLE, not by text: the reject modal is always mounted, and a closed
    // `<dialog>` keeps its own Reject button out of the accessibility tree.
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("choosing a file with no upload handler falls back to a demo toast", () => {
    renderImport();
    const input = screen.getByLabelText("Choose file…");
    const file = new File(["hello"], "notes.md", { type: "text/markdown" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(
      screen.queryByText(/Demo — notes.md would upload and extract here\./),
    ).not.toBeNull();
  });

  it("choosing a file with an upload handler forwards the File and skips the demo toast", () => {
    const onUploadFile = vi.fn();
    renderImport({ onUploadFile });
    const input = screen.getByLabelText("Choose file…");
    const file = new File(["hello"], "notes.md", { type: "text/markdown" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onUploadFile).toHaveBeenCalledWith(file);
    expect(screen.queryByText(/would upload and extract here/)).toBeNull();
  });

  it("selecting no file leaves the input a no-op", () => {
    const onUploadFile = vi.fn();
    renderImport({ onUploadFile });
    const input = screen.getByLabelText("Choose file…");
    fireEvent.change(input, { target: { files: [] } });
    expect(onUploadFile).not.toHaveBeenCalled();
  });

  it("shows in-flight uploads with a status label, colored by outcome", () => {
    renderImport({
      uploads: [
        { id: "u1", filename: "a.md", status: "done" },
        { id: "u2", filename: "b.md", status: "failed", error: "Unreadable file" },
      ],
    });
    expect(screen.queryByText("Done")).not.toBeNull();
    expect(screen.queryByText(/Failed — Unreadable file/)).not.toBeNull();
  });

  it("says the unextractable formats are unsupported rather than demoing them", () => {
    renderImport();
    // It used to be a button that toasted "Demo — …would stage changes for
    // review" for formats with no extractor, next to a real .md/.txt uploader.
    expect(screen.queryByText(/not supported yet/)).not.toBeNull();
    expect(screen.queryByText(/^Demo —/)).toBeNull();
    const panel = screen.getByText(/not supported yet/).closest("[aria-disabled]");
    expect(panel?.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByText(/Weave cannot extract these formats yet/)).not.toBeNull();
  });

  it("renders document history rows with review-budget counts and a proposal link", () => {
    renderImport({ documents: [doc()] });
    expect(screen.queryByText("menu.md")).not.toBeNull();
    expect(screen.queryByText("1 pending · 2 accepted · 0 rejected")).not.toBeNull();
    const link = screen.getByText("Review proposal");
    expect(link.getAttribute("href")).toBe("/versions?proposal=p-1");
  });

  it("a document with no proposal yet shows no review link, and errors append to the status", () => {
    renderImport({
      documents: [doc({ status: "failed", error: "Bad markdown", proposalId: null })],
    });
    expect(screen.queryByText(/Failed — Bad markdown/)).not.toBeNull();
    expect(screen.queryByText("Review proposal")).toBeNull();
  });

  it("uses a custom proposalHref when the container supplies one", () => {
    renderImport({ documents: [doc()], proposalHref: (id) => `/custom/${id}` });
    const link = screen.getByText("Review proposal");
    expect(link.getAttribute("href")).toBe("/custom/p-1");
  });

  it("gates.stage disables the dropzone and file upload, visible with a reason", () => {
    const onUploadFile = vi.fn();
    renderImport({
      onUploadFile,
      gates: { stage: "A Contributor stages changes — ask an Owner for the role." },
    });
    // The format panel states the truth and is inert: it was a clickable
    // dropzone that toasted "Demo — …", beside a real uploader taking .md/.txt.
    const dropzone = screen.getByText(/not supported yet/).closest("[aria-disabled]");
    expect(dropzone?.getAttribute("aria-disabled")).toBe("true");
    const input = screen.getByLabelText("Choose file…");
    const file = new File(["hello"], "notes.md", { type: "text/markdown" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onUploadFile).not.toHaveBeenCalled();
    expect(
      screen.getAllByText("A Contributor stages changes — ask an Owner for the role.")
        .length,
    ).toBeGreaterThan(0);
  });

  it("gates.merge disables per-row Accept/Reject and bulk-approve, visible with a reason", () => {
    const onReviewChange = vi.fn();
    renderImport({
      items: [item()],
      onReviewChange,
      gates: { merge: "A Steward merges changes — ask an Owner for the role." },
    });
    const accept = screen.getByRole("button", { name: "Accept" });
    expect(accept.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(accept);
    expect(onReviewChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTitle(/Bulk-approve everything/));
    expect(onReviewChange).not.toHaveBeenCalled();
    expect(
      screen.getAllByText("A Steward merges changes — ask an Owner for the role.").length,
    ).toBeGreaterThan(0);
  });

  // Documents tab (Phase 3a — moved off the deleted /governance page).
  it("switching to the Documents tab shows the moved DocumentsPanel and its Add document action", () => {
    renderImport();
    expect(screen.queryByText("Add document")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Documents" }));
    expect(screen.queryByText("Scan for changes")).toBeNull();
    expect(screen.getByText("Add document")).not.toBeNull();
  });

  it("Add document opens the AddDocumentDrawer, which creates a draft and toasts", () => {
    renderImport();
    fireEvent.click(screen.getByRole("tab", { name: "Documents" }));
    fireEvent.click(screen.getByText("Add document"));
    fireEvent.change(screen.getByLabelText("Document title *"), {
      target: { value: "New Policy" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    expect(screen.queryByText(/Draft policy page/)).not.toBeNull();
  });
});
