import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Statement } from "@/lib/schemas/governance";

import { DocumentsPanel, type DocumentsPanelProps } from "./DocumentsPanel";

/**
 * DocumentsPanel — one card per governance document: derived counts, the
 * named-graph toggle (active vs. switched-off/dimmed), the optional
 * card-level Edit pencil (onEditDocument present vs. absent), and the three
 * row actions (view document / reconcile / view statements).
 */

const STATEMENT = (over: Partial<Statement> = {}): Statement => ({
  name: "no-raw-card-data",
  document: "Payments policy",
  section: "3.2",
  quote: "Card numbers are never stored raw.",
  rfc: "MUST",
  shape: "shape:no-raw-card",
  ...over,
});

const BASE: DocumentsPanelProps = {
  documents: [{ name: "Payments policy", category: "Payments" }],
  statements: [STATEMENT(), STATEMENT({ name: "recorded-only", shape: null })],
  activeGraphs: {},
  onToggleGraph: vi.fn(),
  onViewDocument: vi.fn(),
  onReconcile: vi.fn(),
  onViewStatements: vi.fn(),
};

describe("DocumentsPanel", () => {
  it("renders derived counts and defaults the named graph to active", () => {
    render(<DocumentsPanel {...BASE} />);
    expect(screen.getByText("Payments policy")).not.toBeNull();
    expect(screen.getByText("Payments")).not.toBeNull();
    expect(screen.getByText("named graph · active")).not.toBeNull();
    expect(screen.getByText("2")).not.toBeNull(); // statements extracted
  });

  it("dims the card and reports 'off' once its graph is toggled inactive", () => {
    const { container } = render(
      <DocumentsPanel {...BASE} activeGraphs={{ "Payments policy": false }} />,
    );
    expect(screen.getByText("named graph · off")).not.toBeNull();
    expect(container.querySelector(".opacity-50")).not.toBeNull();
  });

  it("calls onToggleGraph with the document name", () => {
    const onToggleGraph = vi.fn();
    render(<DocumentsPanel {...BASE} onToggleGraph={onToggleGraph} />);
    fireEvent.click(screen.getByRole("switch"));
    expect(onToggleGraph).toHaveBeenCalledWith("Payments policy");
  });

  it("hides the Edit pencil when onEditDocument is not given, shows and wires it when it is", () => {
    const { rerender } = render(<DocumentsPanel {...BASE} />);
    expect(screen.queryByLabelText("Edit Payments policy")).toBeNull();

    const onEditDocument = vi.fn();
    rerender(<DocumentsPanel {...BASE} onEditDocument={onEditDocument} />);
    fireEvent.click(screen.getByLabelText("Edit Payments policy"));
    expect(onEditDocument).toHaveBeenCalledWith("Payments policy");
  });

  it("wires the view document, reconcile and view statements actions", () => {
    const onViewDocument = vi.fn();
    const onReconcile = vi.fn();
    const onViewStatements = vi.fn();
    render(
      <DocumentsPanel
        {...BASE}
        onViewDocument={onViewDocument}
        onReconcile={onReconcile}
        onViewStatements={onViewStatements}
      />,
    );
    fireEvent.click(screen.getByText("View document"));
    fireEvent.click(screen.getByText("Reconcile with AI"));
    fireEvent.click(screen.getByText("View statements"));
    expect(onViewDocument).toHaveBeenCalledWith("Payments policy");
    expect(onReconcile).toHaveBeenCalledWith("Payments policy");
    expect(onViewStatements).toHaveBeenCalledWith("Payments policy");
  });

  it("singularises the statement count wording for exactly one statement", () => {
    render(
      <DocumentsPanel
        {...BASE}
        statements={[STATEMENT({ document: "Payments policy" })]}
      />,
    );
    expect(screen.getByText(/statement extracted$/)).not.toBeNull();
    expect(screen.queryByText(/statements extracted$/)).toBeNull();
  });
});
