import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TablePagination } from "./TablePagination";

describe("TablePagination", () => {
  it("shows the honest range and marks the current page", () => {
    const onPageChange = vi.fn();
    render(
      <TablePagination total={43} page={2} pageSize={20} onPageChange={onPageChange} />,
    );
    expect(screen.getByText("Showing 21–40 of 43")).toBeTruthy();
    expect(screen.getByRole("button", { name: "2" }).getAttribute("aria-current")).toBe(
      "page",
    );
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });

  it("truncates the final page range", () => {
    render(<TablePagination total={43} page={3} pageSize={20} onPageChange={vi.fn()} />);
    expect(screen.getByText("Showing 41–43 of 43")).toBeTruthy();
  });

  it("hides page buttons when everything fits on one page", () => {
    render(<TablePagination total={12} page={1} pageSize={20} onPageChange={vi.fn()} />);
    expect(screen.getByText("Showing 1–12 of 12")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says 'Showing 0 of 0' when empty", () => {
    render(<TablePagination total={0} page={1} pageSize={20} onPageChange={vi.fn()} />);
    expect(screen.getByText("Showing 0 of 0")).toBeTruthy();
  });
});
