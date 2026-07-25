import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ConfidenceBar, confidenceColor } from "./ConfidenceBar";

describe("confidenceColor", () => {
  it("bands: ≥90 success, ≥70 warn, else danger", () => {
    expect(confidenceColor(96)).toBe("var(--color-success)");
    expect(confidenceColor(78)).toBe("var(--color-warn)");
    expect(confidenceColor(55)).toBe("var(--color-danger)");
  });
});

describe("ConfidenceBar", () => {
  it("shows the percentage and fill", () => {
    render(<ConfidenceBar value={96} />);
    const bar = screen.getByRole("progressbar", { name: "Confidence" });
    expect(bar.getAttribute("aria-valuenow")).toBe("96");
    expect(screen.getByText("96%")).toBeDefined();
  });

  it("calls out low confidence under 70", () => {
    render(<ConfidenceBar value={55} />);
    expect(screen.getByText(/low confidence/)).toBeDefined();
  });
});
