import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ChangeRow } from "./ChangeRow";
import type { ChangeRowProps } from "./ChangeRow";
import { ReviewProgress, reviewCounts } from "./ReviewProgress";

const setup = (props: Partial<ChangeRowProps> = {}) => {
  render(
    <ChangeRow
      entity="Order handling"
      kind="Sub-process"
      tag="ADD"
      note="groups the placed → served flow"
      {...props}
    />,
  );
};

describe("ChangeRow", () => {
  it("renders entity, kind pill, tag and sentence", () => {
    setup();
    expect(screen.getByText("Order handling")).not.toBeNull();
    expect(screen.getByText("Sub-process")).not.toBeNull();
    expect(screen.getByText("ADD").className).toContain("text-success");
    expect(screen.getByText("groups the placed → served flow")).not.toBeNull();
  });

  it("has no mark-reviewed checkbox — status is the only review control", () => {
    setup({ status: "pending", onAccept: vi.fn(), onReject: vi.fn() });
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("dims a row once it has been decided, either way", () => {
    setup({ status: "accepted", tag: "DEL" });
    expect(screen.getByText("Order handling").className).toContain("opacity-55");
    expect(screen.getByText("DEL").className).toContain("text-danger");
  });

  it("leaves a pending row undimmed", () => {
    setup({ status: "pending" });
    expect(screen.getByText("Order handling").className).not.toContain("opacity-55");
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

  it("shows Accept/Reject visible-but-disabled, with the reason, when reviewGate is set", () => {
    const onAccept = vi.fn();
    const onReject = vi.fn();
    setup({
      status: "pending",
      onAccept,
      onReject,
      reviewGate: "A Steward merges changes — ask an Owner for the role.",
    });
    const accept = screen.getByRole("button", { name: "Accept" });
    const reject = screen.getByRole("button", { name: "Reject" });
    expect(accept.getAttribute("aria-disabled")).toBe("true");
    expect(reject.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(accept);
    fireEvent.click(reject);
    expect(onAccept).not.toHaveBeenCalled();
    expect(onReject).not.toHaveBeenCalled();
    expect(
      screen.getByText("A Steward merges changes — ask an Owner for the role."),
    ).not.toBeNull();
  });
});

describe("ReviewProgress", () => {
  it("counts accepted AND rejected as reviewed, and segments the fill", () => {
    const { container } = render(<ReviewProgress accepted={3} rejected={1} total={8} />);
    expect(
      screen
        .getByRole("progressbar", { name: "4/8 reviewed" })
        .getAttribute("aria-valuenow"),
    ).toBe("50");
    expect(screen.getByText("4/8 reviewed")).not.toBeNull();
    const fills = container.querySelectorAll<HTMLElement>("[role=progressbar] > span");
    expect(fills).toHaveLength(2);
    expect(fills[0].className).toContain("bg-success");
    expect(fills[0].style.width).toBe("37.5%");
    expect(fills[1].className).toContain("bg-warn");
    expect(fills[1].style.width).toBe("12.5%");
  });

  it("handles an empty changelog without dividing by zero", () => {
    render(<ReviewProgress accepted={0} rejected={0} total={0} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });
});

describe("reviewCounts", () => {
  it("tallies the three states, treating an absent status as undecided", () => {
    expect(
      reviewCounts([
        { status: "accepted" },
        { status: "accepted" },
        { status: "rejected" },
        { status: "pending" },
        {},
      ]),
    ).toEqual({ accepted: 2, rejected: 1, total: 5 });
  });
});
