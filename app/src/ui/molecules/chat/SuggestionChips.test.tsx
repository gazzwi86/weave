import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SuggestionChips } from "./SuggestionChips";

describe("SuggestionChips", () => {
  it("renders a chip per suggestion and reports picks", () => {
    const onPick = vi.fn();
    render(
      <SuggestionChips
        suggestions={["Draft a rule from this page", "Add a task after Order placed"]}
        onPick={onPick}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(2);
    fireEvent.click(screen.getByText("Draft a rule from this page"));
    expect(onPick).toHaveBeenCalledWith("Draft a rule from this page");
  });

  it("renders nothing when there are no suggestions", () => {
    const { container } = render(<SuggestionChips suggestions={[]} onPick={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });
});
