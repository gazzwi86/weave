import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Spinner } from "./Spinner";

describe("Spinner", () => {
  it("announces loading status", () => {
    render(<Spinner />);
    const s = screen.getByRole("status", { name: "Loading" });
    expect(s.className).toContain("animate-spin");
  });

  it("accepts size and label", () => {
    render(<Spinner size={28} label="Running checks" />);
    expect(screen.getByRole("status", { name: "Running checks" }).style.width).toBe(
      "28px",
    );
  });
});
