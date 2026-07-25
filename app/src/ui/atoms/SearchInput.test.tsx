import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SearchInput } from "./SearchInput";

describe("SearchInput", () => {
  it("is a searchbox named Search by default", () => {
    render(<SearchInput placeholder="Search instances…" />);
    const box = screen.getByRole("searchbox", { name: "Search" });
    expect(box.getAttribute("placeholder")).toBe("Search instances…");
  });

  it("accepts a custom accessible name", () => {
    render(<SearchInput aria-label="Filter members" />);
    expect(screen.getByRole("searchbox", { name: "Filter members" })).toBeDefined();
  });
});
