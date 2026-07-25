import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it("renders icon, title, message and action", () => {
    const { container } = render(
      <EmptyState
        icon="search"
        title="Nothing matches"
        action={<button type="button">Clear filters</button>}
      >
        Clear a facet or the search.
      </EmptyState>,
    );
    expect(container.querySelector("svg")).toBeTruthy();
    expect(screen.getByText("Nothing matches")).toBeTruthy();
    expect(screen.getByText("Clear a facet or the search.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeTruthy();
  });

  it("renders message-only without optional parts", () => {
    const { container } = render(<EmptyState>Nothing here yet.</EmptyState>);
    expect(screen.getByText("Nothing here yet.")).toBeTruthy();
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
