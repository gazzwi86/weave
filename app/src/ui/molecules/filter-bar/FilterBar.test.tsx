import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FilterBar } from "./FilterBar";

describe("FilterBar", () => {
  it("wires search changes through onSearchChange", () => {
    const onSearchChange = vi.fn();
    render(
      <FilterBar
        searchValue=""
        onSearchChange={onSearchChange}
        searchLabel="Search entities"
      />,
    );
    fireEvent.change(screen.getByRole("searchbox", { name: "Search entities" }), {
      target: { value: "espresso" },
    });
    expect(onSearchChange).toHaveBeenCalledWith("espresso");
  });

  it("renders chips with state and fires onChipToggle", () => {
    const onChipToggle = vi.fn();
    render(
      <FilterBar
        searchValue=""
        onSearchChange={vi.fn()}
        chips={[
          { id: "data", label: "Data", active: true, count: 8 },
          { id: "triggers", label: "Triggers", dimmed: true },
        ]}
        onChipToggle={onChipToggle}
      />,
    );
    const data = screen.getByRole("button", { name: /Data/ });
    expect(data.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(data);
    expect(onChipToggle).toHaveBeenCalledWith("data");
  });

  it("renders trailing children after the spacer", () => {
    render(
      <FilterBar searchValue="" onSearchChange={vi.fn()}>
        <span>Sort: stratum</span>
      </FilterBar>,
    );
    expect(screen.getByText("Sort: stratum")).toBeTruthy();
  });
});
