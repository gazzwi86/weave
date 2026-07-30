import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { KChip } from "./KChip";

describe("KChip", () => {
  it("exposes active state via aria-pressed", () => {
    render(<KChip label="All" active />);
    const chip = screen.getByRole("button", { name: "All" });
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(chip.className).toContain("bg-accent-soft");
  });

  it("defaults to inactive, un-dimmed", () => {
    render(<KChip label="Merge" />);
    const chip = screen.getByRole("button", { name: "Merge" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(chip.className).toContain("text-text-muted");
  });

  it("renders dot and count when given", () => {
    render(<KChip label="Data" dotColor="#34d399" count={12} dimmed />);
    const chip = screen.getByRole("button", { name: /Data/ });
    expect(chip.textContent).toContain("12");
    expect(chip.className).toContain("text-text-subtle");
  });

  /*
   * The dimmed look must never be built from opacity again: at `opacity-[.38]`
   * this chip measured 1.81:1 (axe, /settings/members) because fading text toward
   * its background is a contrast reduction by definition. Asserted on the class
   * string because that is where the regression would reappear — jsdom computes
   * no ratios.
   */
  it("never fades dimmed text with opacity", () => {
    render(<KChip label="Owners" dimmed />);
    expect(screen.getByRole("button", { name: "Owners" }).className).not.toContain(
      "opacity",
    );
  });
});
