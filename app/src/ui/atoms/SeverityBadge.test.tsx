import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SeverityBadge } from "./SeverityBadge";

describe("SeverityBadge", () => {
  it("renders the severity word with its tint", () => {
    render(<SeverityBadge severity="violation" />);
    expect(screen.getByText("violation").className).toContain("text-danger");
    render(<SeverityBadge severity="warning" />);
    expect(screen.getByText("warning").className).toContain("text-warn");
    render(<SeverityBadge severity="info" />);
    expect(screen.getByText("info").className).toContain("text-text-muted");
  });

  it("aliases critical/normal to the mock's violation/info looks", () => {
    render(<SeverityBadge severity="critical" />);
    expect(screen.getByText("critical").className).toContain("text-danger");
    render(<SeverityBadge severity="normal" />);
    expect(screen.getByText("normal").className).toContain("bg-overlay");
  });
});
