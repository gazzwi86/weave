import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Tooltip } from "./Tooltip";

describe("Tooltip", () => {
  it("renders a ? button described by the tooltip", () => {
    render(<Tooltip title="Model health">A quick pulse.</Tooltip>);
    const btn = screen.getByRole("button", { name: /Model health/ });
    const tip = screen.getByRole("tooltip", { hidden: true });
    expect(btn.getAttribute("aria-describedby")).toBe(tip.id);
    expect(tip.textContent).toContain("A quick pulse.");
  });

  it("renders the how footer and placement classes", () => {
    render(
      <Tooltip title="Tokens" how="Caps cascade." up alignRight>
        Meter for AI usage.
      </Tooltip>,
    );
    const tip = screen.getByRole("tooltip", { hidden: true });
    expect(tip.textContent).toContain("Caps cascade.");
    expect(tip.className).toContain("bottom-[calc(100%+9px)]");
    expect(tip.className).toContain("right-[-10px]");
  });
});
