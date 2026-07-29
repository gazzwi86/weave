import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RuleRow } from "./RuleRow";
import type { RuleRowProps } from "./RuleRow";

const fail = {
  node: "ds-staff",
  focus: "bellbird:dataset/staff-records",
  path: "bellbird:dataClassification",
  value: "— (absent)",
  message: "Staff records has no data classification — classify it restricted.",
};

const setup = (props: Partial<RuleRowProps> = {}) => {
  const handlers = {
    onToggle: vi.fn(),
    onFixWithAI: vi.fn(),
    onOpenInstance: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
  };
  render(
    <RuleRow
      id="DatasetClassificationShape"
      message="Every dataset and field must carry a data classification."
      constraint="sh:path bellbird:dataClassification · sh:minCount 1"
      target="Dataset · Field"
      severity="violation"
      targets={17}
      fails={[fail]}
      expanded={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
};

const header = () =>
  screen.getByRole("button", { name: /Every dataset and field must carry/ });

describe("RuleRow", () => {
  it("shows shape id, severity and the failing count", () => {
    setup();
    expect(screen.getByText("DatasetClassificationShape")).not.toBeNull();
    expect(screen.getByText("violation")).not.toBeNull();
    expect(screen.getByText("1").className).toContain("text-danger");
    expect(header().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(/Focus node/)).toBeNull();
  });

  it("toggles on click and keyboard", () => {
    const { onToggle } = setup();
    fireEvent.click(header());
    fireEvent.keyDown(header(), { key: "Enter" });
    fireEvent.keyDown(header(), { key: " " });
    fireEvent.keyDown(header(), { key: "x" });
    expect(onToggle).toHaveBeenCalledTimes(3);
  });

  it("expanded: renders each sh:ValidationResult with its actions", () => {
    const { onFixWithAI, onOpenInstance, onToggle } = setup({ expanded: true });
    expect(screen.getByText(/Staff records has no data classification/)).not.toBeNull();
    expect(screen.getByText("bellbird:dataset/staff-records")).not.toBeNull();
    expect(screen.getByText("bellbird:DatasetClassificationShape")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fix with AI" }));
    expect(onFixWithAI).toHaveBeenCalledWith(fail);
    fireEvent.click(screen.getByRole("button", { name: "Open instance" }));
    expect(onOpenInstance).toHaveBeenCalledWith("ds-staff");
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("conforms when nothing fails", () => {
    setup({ expanded: true, fails: [], note: "card_pan is tokenised." });
    expect(screen.getByText("pass").className).toContain("text-success");
    expect(
      screen.getByText(/Conforms — all 17 targets pass\. card_pan is tokenised\./),
    ).not.toBeNull();
  });

  it("warning severity uses the amber count and glyph", () => {
    setup({ severity: "warning", expanded: true });
    expect(screen.getByText("1").className).toContain("text-warn");
    expect(screen.getByText(/⚠/)).not.toBeNull();
  });

  it("edit/delete fire without toggling; hidden when handlers absent", () => {
    const { onEdit, onDelete, onToggle } = setup();
    fireEvent.click(
      screen.getByRole("button", { name: "Edit DatasetClassificationShape" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Retire DatasetClassificationShape" }),
    );
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("renders no action cluster when neither handler is given", () => {
    setup({ onEdit: undefined, onDelete: undefined });
    expect(screen.queryByRole("button", { name: /Edit/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Retire/ })).toBeNull();
  });
});
