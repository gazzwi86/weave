import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { NavTree } from "./NavTree";
import type { NavTreeNode } from "./NavTree";

const nodes: NavTreeNode[] = [
  {
    id: "company",
    label: "Company",
    children: [
      { id: "company/culture", label: "Culture" },
      { id: "company/goals", label: "Goals" },
    ],
  },
  {
    id: "domains",
    label: "Domains",
    children: [
      {
        id: "domains/kitchen",
        label: "kitchen",
        children: [{ id: "domains/kitchen/prep", label: "Prep", badge: "draft" }],
      },
    ],
  },
];

const setup = (props: Partial<Parameters<typeof NavTree>[0]> = {}) => {
  const onSelect = vi.fn();
  render(<NavTree nodes={nodes} onSelect={onSelect} {...props} />);
  return onSelect;
};

const item = (name: RegExp) => screen.getByRole("treeitem", { name });

describe("NavTree", () => {
  it("derives folder counts from the data", () => {
    setup();
    expect(item(/^Company/).textContent).toContain("Company2");
    expect(item(/^Domains/).textContent).toContain("Domains1");
  });

  it("renders badges and marks the active file selected", () => {
    setup({ activeId: "company/goals" });
    expect(item(/^Goals$/).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("draft")).not.toBeNull();
  });

  it("starts folders collapsed via defaultCollapsed", () => {
    setup({ defaultCollapsed: ["company"] });
    expect(item(/^Company/).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Culture")).toBeNull();
  });

  it("selects files and toggles folders on click", () => {
    const onSelect = setup();
    fireEvent.click(screen.getByText("Culture"));
    expect(onSelect).toHaveBeenCalledWith("company/culture");
    fireEvent.click(screen.getByText("Company"));
    expect(item(/^Company/).getAttribute("aria-expanded")).toBe("false");
  });

  it("moves focus with ArrowDown/ArrowUp across visible items only", () => {
    setup({ defaultCollapsed: ["domains"] });
    const company = item(/^Company/);
    company.focus();
    fireEvent.keyDown(company, { key: "ArrowDown" });
    expect(document.activeElement).toBe(item(/^Culture$/));
    fireEvent.keyDown(item(/^Culture$/), { key: "ArrowDown" });
    fireEvent.keyDown(item(/^Goals$/), { key: "ArrowDown" });
    // domains is collapsed — its child is not reachable
    expect(document.activeElement).toBe(item(/^Domains/));
    fireEvent.keyDown(item(/^Domains/), { key: "ArrowUp" });
    expect(document.activeElement).toBe(item(/^Goals$/));
  });

  it("expands, descends, collapses and ascends with ArrowRight/ArrowLeft", () => {
    setup({ defaultCollapsed: ["company"] });
    const company = item(/^Company/);
    company.focus();
    fireEvent.keyDown(company, { key: "ArrowRight" });
    expect(company.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(company, { key: "ArrowRight" });
    expect(document.activeElement).toBe(item(/^Culture$/));
    fireEvent.keyDown(item(/^Culture$/), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(company);
    fireEvent.keyDown(company, { key: "ArrowLeft" });
    expect(company.getAttribute("aria-expanded")).toBe("false");
  });

  it("jumps with Home/End and activates with Enter and Space", () => {
    const onSelect = setup();
    const company = item(/^Company/);
    company.focus();
    fireEvent.keyDown(company, { key: "End" });
    expect(document.activeElement).toBe(item(/^Prep/));
    fireEvent.keyDown(item(/^Prep/), { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("domains/kitchen/prep");
    fireEvent.keyDown(item(/^Prep/), { key: " " });
    expect(onSelect).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(item(/^Prep/), { key: "Home" });
    expect(document.activeElement).toBe(company);
  });

  it("ignores unrelated keys", () => {
    const onSelect = setup();
    const company = item(/^Company/);
    company.focus();
    fireEvent.keyDown(company, { key: "a" });
    expect(document.activeElement).toBe(company);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
