import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Statement } from "@/lib/schemas/governance";
import type { WikiPage } from "@/lib/schemas/wiki";

import { DocViewerDrawer, type DocViewerDrawerProps } from "./DocViewerDrawer";

/**
 * DocViewerDrawer — W2 (one substrate, two surfaces): with a wiki page it
 * renders that page; without one it falls back to statement stubs. Covers
 * both branches, the singular/plural "statement(s)" wording, and the
 * page-present-but-no-onEdit case that hides the Edit button.
 */

// jsdom does not implement HTMLDialogElement.showModal/close — stub them so
// useModalDialog's effect does not throw (see RejectReasonModal.test.tsx).
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const STATEMENT = (over: Partial<Statement> = {}): Statement => ({
  name: "no-raw-card-data",
  document: "Payments policy",
  section: "3.2",
  quote: "Card numbers are never stored raw.",
  rfc: "MUST",
  shape: "shape:no-raw-card",
  ...over,
});

const PAGE = (over: Partial<WikiPage> = {}): WikiPage => ({
  id: "domains/payments/policy",
  title: "Payments policy",
  type: "policy-doc",
  tags: [],
  entities: [],
  by: "Aroha",
  when: "2026-07-20",
  body: ["## Card handling", "Card numbers are never stored raw."],
  ...over,
});

const BASE: DocViewerDrawerProps = {
  open: true,
  document: { name: "Payments policy", category: "Payments" },
  statements: [STATEMENT()],
  graphActive: true,
  entities: {},
  onClose: vi.fn(),
  onViewStatements: vi.fn(),
  onWikilink: vi.fn(),
  onEntity: vi.fn(),
};

describe("DocViewerDrawer", () => {
  it("falls back to statement stubs when the document has no wiki page", () => {
    render(<DocViewerDrawer {...BASE} page={undefined} />);
    expect(
      screen.queryByText("1 statement extracted from this document:"),
    ).not.toBeNull();
    expect(screen.queryByText("no-raw-card-data")).not.toBeNull();
    expect(screen.queryByText(/has no wiki page yet/)).not.toBeNull();
  });

  it("pluralizes the stub count for more than one statement", () => {
    render(
      <DocViewerDrawer
        {...BASE}
        page={undefined}
        statements={[STATEMENT({ name: "s1" }), STATEMENT({ name: "s2" })]}
      />,
    );
    expect(
      screen.queryByText("2 statements extracted from this document:"),
    ).not.toBeNull();
  });

  it("clicking a stub reports the document name for statement drill-down", () => {
    const onViewStatements = vi.fn();
    render(
      <DocViewerDrawer {...BASE} page={undefined} onViewStatements={onViewStatements} />,
    );
    fireEvent.click(screen.getByText("no-raw-card-data"));
    expect(onViewStatements).toHaveBeenCalledWith("Payments policy");
  });

  it("renders the wiki page body when the document has one", () => {
    render(<DocViewerDrawer {...BASE} page={PAGE()} />);
    expect(screen.queryByText(/Card handling/)).not.toBeNull();
    expect(screen.queryByText(/wiki page, rendered here/)).not.toBeNull();
  });

  it("shows Edit only when there is a page AND an onEdit handler", () => {
    const { rerender } = render(
      <DocViewerDrawer {...BASE} page={PAGE()} onEdit={undefined} />,
    );
    expect(screen.queryByText("Edit")).toBeNull();

    const onEdit = vi.fn();
    rerender(<DocViewerDrawer {...BASE} page={PAGE()} onEdit={onEdit} />);
    fireEvent.click(screen.getByText("Edit"));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it("shows the graph named-graph state as active or off", () => {
    const { rerender } = render(<DocViewerDrawer {...BASE} graphActive />);
    expect(screen.queryByText(/named graph · active/)).not.toBeNull();
    rerender(<DocViewerDrawer {...BASE} graphActive={false} />);
    expect(screen.queryByText(/named graph · off/)).not.toBeNull();
  });

  it("closing the drawer calls onClose", () => {
    const onClose = vi.fn();
    render(<DocViewerDrawer {...BASE} onClose={onClose} />);
    fireEvent.click(screen.getByText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
