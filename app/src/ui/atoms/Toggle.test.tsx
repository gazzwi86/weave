import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Toggle } from "./Toggle";

describe("Toggle", () => {
  it("is a switch reflecting checked state", () => {
    render(<Toggle checked label="Provenance trails" />);
    const sw = screen.getByRole("switch", { name: "Provenance trails" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });

  it("reports the flipped value on click", () => {
    const onChange = vi.fn();
    render(<Toggle checked={false} label="Diff" onChange={onChange} />);
    screen.getByRole("switch", { name: "Diff" }).click();
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("does not fire when disabled", () => {
    const onChange = vi.fn();
    render(<Toggle checked aria-label="Impact" disabled onChange={onChange} />);
    screen.getByRole("switch", { name: "Impact" }).click();
    expect(onChange).not.toHaveBeenCalled();
  });
});
