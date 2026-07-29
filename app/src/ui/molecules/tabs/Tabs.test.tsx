import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Tabs } from "./Tabs";

const TABS = [
  { id: "docs", label: "Documents", panelId: "panel-docs" },
  { id: "statements", label: "Statements" },
  { id: "rules", label: "Rules" },
];

describe("Tabs", () => {
  it("exposes the aria tabs pattern with a roving tabindex", () => {
    render(
      <Tabs tabs={TABS} activeId="statements" onChange={vi.fn()} label="Governance" />,
    );
    expect(screen.getByRole("tablist", { name: "Governance" })).toBeTruthy();
    const active = screen.getByRole("tab", { name: "Statements" });
    expect(active.getAttribute("aria-selected")).toBe("true");
    expect(active.tabIndex).toBe(0);
    const inactive = screen.getByRole("tab", { name: "Documents" });
    expect(inactive.getAttribute("aria-selected")).toBe("false");
    expect(inactive.tabIndex).toBe(-1);
    expect(inactive.getAttribute("aria-controls")).toBe("panel-docs");
  });

  it("clicking a tab calls onChange", () => {
    const onChange = vi.fn();
    render(<Tabs tabs={TABS} activeId="docs" onChange={onChange} />);
    fireEvent.click(screen.getByRole("tab", { name: "Rules" }));
    expect(onChange).toHaveBeenCalledWith("rules");
  });

  it("arrow keys move focus and select, wrapping at both ends", () => {
    const onChange = vi.fn();
    render(<Tabs tabs={TABS} activeId="docs" onChange={onChange} />);
    const docs = screen.getByRole("tab", { name: "Documents" });
    fireEvent.keyDown(docs, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenCalledWith("rules");
    expect(screen.getByRole("tab", { name: "Rules" })).toBe(document.activeElement);
    fireEvent.keyDown(screen.getByRole("tab", { name: "Rules" }), { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("docs");
    fireEvent.keyDown(docs, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("rules");
    fireEvent.keyDown(docs, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("docs");
  });
});
