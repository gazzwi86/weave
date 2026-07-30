import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ChangeRow } from "./ChangeRow";
import type { ChangeRowProps } from "./ChangeRow";
import { ReviewProgress } from "./ReviewProgress";

const setup = (props: Partial<ChangeRowProps> = {}) => {
  const onReviewedChange = vi.fn();
  render(
    <ChangeRow
      entity="Order handling"
      kind="Sub-process"
      tag="ADD"
      note="groups the placed → served flow"
      reviewed={false}
      onReviewedChange={onReviewedChange}
      {...props}
    />,
  );
  return onReviewedChange;
};

describe("ChangeRow", () => {
  it("renders entity, kind pill, tag and sentence", () => {
    setup();
    expect(screen.getByText("Order handling")).not.toBeNull();
    expect(screen.getByText("Sub-process")).not.toBeNull();
    expect(screen.getByText("ADD").className).toContain("text-success");
    expect(screen.getByText("groups the placed → served flow")).not.toBeNull();
  });

  it("reports checkbox toggles with the next value", () => {
    const onReviewedChange = setup();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Mark Order handling reviewed" }),
    );
    expect(onReviewedChange).toHaveBeenCalledWith(true);
  });

  it("dims reviewed rows and disables the checkbox when merged", () => {
    setup({ reviewed: true, disabled: true, tag: "DEL" });
    const checkbox = screen.getByRole<HTMLInputElement>("checkbox");
    expect(checkbox.disabled).toBe(true);
    expect(checkbox.checked).toBe(true);
    expect(screen.getByText("Order handling").className).toContain("opacity-55");
    expect(screen.getByText("DEL").className).toContain("text-danger");
  });

  it("PAGE tag carries the wiki explainer title", () => {
    setup({ tag: "PAGE" });
    expect(screen.getByText("PAGE").getAttribute("title")).toBe(
      "Wiki page edits ride the same proposal as model changes",
    );
  });

  it("renders no Accept/Reject buttons when a pending change has neither callback", () => {
    setup({ status: "pending" });
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("renders only Accept when a pending change has just onAccept", () => {
    const onAccept = vi.fn();
    setup({ status: "pending", onAccept });
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onAccept).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("renders only Reject when a pending change has just onReject", () => {
    const onReject = vi.fn();
    setup({ status: "pending", onReject });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("renders both Accept and Reject when a pending change has both callbacks", () => {
    setup({ status: "pending", onAccept: vi.fn(), onReject: vi.fn() });
    expect(screen.getByRole("button", { name: "Accept" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Reject" })).not.toBeNull();
  });

  it("hides Accept/Reject once a change is no longer pending, even with callbacks", () => {
    setup({ status: "accepted", onAccept: vi.fn(), onReject: vi.fn() });
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });
});

describe("ReviewProgress", () => {
  it("derives the percentage and label from counts", () => {
    render(<ReviewProgress reviewed={4} total={8} />);
    expect(
      screen
        .getByRole("progressbar", { name: "4/8 reviewed" })
        .getAttribute("aria-valuenow"),
    ).toBe("50");
    expect(screen.getByText("4/8 reviewed")).not.toBeNull();
  });

  it("handles an empty changelog without dividing by zero", () => {
    render(<ReviewProgress reviewed={0} total={0} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });
});
