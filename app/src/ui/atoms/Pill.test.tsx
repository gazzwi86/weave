import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Pill } from "./Pill";

describe("Pill", () => {
  it("defaults to the neutral count pill", () => {
    render(<Pill>24</Pill>);
    expect(screen.getByText("24").className).toContain("bg-overlay");
  });

  it("renders status variants with their tints", () => {
    render(<Pill variant="published">published</Pill>);
    expect(screen.getByText("published").className).toContain("text-success");
    render(<Pill variant="unconfirmed">unconfirmed</Pill>);
    expect(screen.getByText("unconfirmed").className).toContain("border-dashed");
    render(<Pill variant="open">open</Pill>);
    expect(screen.getByText("open").className).toContain("text-accent");
  });

  it("merges a custom className", () => {
    render(<Pill className="extra">x</Pill>);
    expect(screen.getByText("x").className).toContain("extra");
  });
});
