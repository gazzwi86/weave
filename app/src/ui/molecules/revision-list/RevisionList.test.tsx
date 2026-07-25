import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RevisionList } from "./RevisionList";
import type { Revision } from "./RevisionList";

const revisions: Revision[] = [
  {
    who: "Ben Melbourne",
    when: "2d ago",
    summary: "Tightened the review cadence",
    diff: [
      ["del", "- Reviewed quarterly."],
      ["add", "- Reviewed monthly."],
    ],
  },
  { who: "Shelley Hamer", when: "Jul 08", summary: "Page created" },
];

describe("RevisionList", () => {
  it("renders who/when/summary rows", () => {
    render(<RevisionList revisions={revisions} />);
    expect(screen.getByText("Ben Melbourne")).toBeTruthy();
    expect(screen.getByText("· 2d ago")).toBeTruthy();
    expect(screen.getByText("Page created")).toBeTruthy();
  });

  it("only offers a diff button where a diff exists", () => {
    render(<RevisionList revisions={revisions} />);
    expect(screen.getAllByRole("button", { name: "View markdown diff" })).toHaveLength(1);
  });

  it("toggles the inline diff and reports the revision index", () => {
    const onViewDiff = vi.fn();
    render(<RevisionList revisions={revisions} onViewDiff={onViewDiff} />);
    fireEvent.click(screen.getByRole("button", { name: "View markdown diff" }));
    expect(onViewDiff).toHaveBeenCalledWith(0);
    expect(screen.getByText("- Reviewed monthly.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide markdown diff" }));
    expect(screen.queryByText("- Reviewed monthly.")).toBeNull();
    // Closing the diff does not re-fire the callback
    expect(onViewDiff).toHaveBeenCalledTimes(1);
  });
});
