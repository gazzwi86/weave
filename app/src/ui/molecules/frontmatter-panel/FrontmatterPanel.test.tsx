import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FrontmatterPanel } from "./FrontmatterPanel";

const baseProps = {
  type: "capability-note",
  title: "Par levels — why they exist",
  resources: [{ id: "art-par", label: "PAR sheet", color: "#16a34a" }],
  tags: ["inventory", "rationale"],
  revisedBy: "Ben Melbourne",
  revisedWhen: "2d ago",
};

describe("FrontmatterPanel", () => {
  it("renders type, title, tags and the PROV line", () => {
    render(<FrontmatterPanel {...baseProps} onEntity={vi.fn()} />);
    expect(screen.getByText("capability-note")).toBeTruthy();
    expect(screen.getByText("Par levels — why they exist")).toBeTruthy();
    expect(screen.getByText("inventory")).toBeTruthy();
    expect(screen.getByText("Ben Melbourne")).toBeTruthy();
    expect(screen.getByText("prov:wasRevisionOf")).toBeTruthy();
  });

  it("fires onEntity from a resource chip", () => {
    const onEntity = vi.fn();
    render(<FrontmatterPanel {...baseProps} onEntity={onEntity} />);
    fireEvent.click(screen.getByText("PAR sheet"));
    expect(onEntity).toHaveBeenCalledWith("art-par");
  });

  it("shows the empty-resources note for company pages", () => {
    render(<FrontmatterPanel {...baseProps} resources={[]} onEntity={vi.fn()} />);
    expect(screen.getByText("none — a page about the business itself")).toBeTruthy();
  });

  it("shows the Edit button only when onEdit is given", () => {
    const onEdit = vi.fn();
    const { rerender } = render(<FrontmatterPanel {...baseProps} onEntity={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    rerender(<FrontmatterPanel {...baseProps} onEntity={vi.fn()} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledOnce();
  });
});
