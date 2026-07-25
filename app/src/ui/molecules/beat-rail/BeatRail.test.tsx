import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BeatRail } from "./BeatRail";

const beats = ["Consent", "Concrete anchor", "Laddering loop", "Teach-back"];

describe("BeatRail", () => {
  it("marks beats before current as done with a check", () => {
    render(<BeatRail beats={beats} current={2} />);
    expect(screen.getByText("✓ Consent").className).toContain("text-success");
    expect(screen.getByText("✓ Concrete anchor")).toBeTruthy();
  });

  it("marks the current beat with accent + aria-current", () => {
    render(<BeatRail beats={beats} current={2} />);
    const current = screen.getByText("Laddering loop · now");
    expect(current.getAttribute("aria-current")).toBe("step");
    expect(current.className).toContain("text-accent");
  });

  it("leaves later beats pending", () => {
    render(<BeatRail beats={beats} current={2} />);
    const pending = screen.getByText("Teach-back");
    expect(pending.getAttribute("aria-current")).toBeNull();
    expect(pending.className).toContain("text-text-subtle");
  });

  it("marks every beat done when current is past the end", () => {
    render(<BeatRail beats={beats} current={beats.length} />);
    expect(screen.getAllByText(/^✓ /)).toHaveLength(beats.length);
  });
});
