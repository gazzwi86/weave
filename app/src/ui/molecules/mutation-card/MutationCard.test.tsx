import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MutationCard } from "./MutationCard";
import type { MutationCardProps } from "./MutationCard";

const setup = (props: Partial<MutationCardProps> = {}) => {
  const handlers = { onApprove: vi.fn(), onReject: vi.fn(), onEdit: vi.fn() };
  render(
    <MutationCard
      type="ADD entity"
      title="Add Component: Bidfood supplier portal"
      confidence={92}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
};

describe("MutationCard", () => {
  it("renders the typed chip, title and confidence", () => {
    setup();
    expect(screen.getByText("ADD entity")).not.toBeNull();
    expect(screen.getByText("Add Component: Bidfood supplier portal")).not.toBeNull();
    expect(
      screen
        .getByRole("progressbar", { name: "Confidence" })
        .getAttribute("aria-valuenow"),
    ).toBe("92");
  });

  it("maps UPDATE to the amber tag and flags low confidence", () => {
    setup({ type: "UPDATE", confidence: 61 });
    expect(screen.getByText("UPDATE").className).toContain("text-warn");
    expect(screen.getByText(/low confidence/)).not.toBeNull();
  });

  it("shows the via chip and evidence slot when given", () => {
    setup({ via: "Vanta", evidence: <span>Sheet “Suppliers” · row 2</span> });
    expect(screen.getByText("via Vanta")).not.toBeNull();
    expect(screen.getByText("Sheet “Suppliers” · row 2")).not.toBeNull();
  });

  it("fires approve/reject/edit without triggering select", () => {
    const onSelect = vi.fn();
    const handlers = setup({ onSelect });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(handlers.onApprove).toHaveBeenCalledTimes(1);
    expect(handlers.onReject).toHaveBeenCalledTimes(1);
    expect(handlers.onEdit).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("selects on card click and keyboard, exposing pressed state", () => {
    const onSelect = vi.fn();
    setup({ onSelect, selected: true });
    const card = screen.getByRole("button", { name: /Add Component/ });
    expect(card.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    fireEvent.keyDown(card, { key: "a" });
    expect(onSelect).toHaveBeenCalledTimes(3);
  });

  it("is inert without onSelect and dims when decided", () => {
    setup({ decision: "rejected" });
    // only the three action buttons — no card-level button role
    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(screen.getByText("ADD entity").closest("div.opacity-50")).not.toBeNull();
  });
});
