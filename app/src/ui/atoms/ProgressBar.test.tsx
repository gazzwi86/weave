import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProgressBar } from "./ProgressBar";

describe("ProgressBar", () => {
  it("exposes progressbar semantics and fill width", () => {
    render(<ProgressBar value={61} label="11/18 reviewed" />);
    const bar = screen.getByRole("progressbar", { name: "11/18 reviewed" });
    expect(bar.getAttribute("aria-valuenow")).toBe("61");
    expect((bar.firstElementChild as HTMLElement).style.width).toBe("61%");
  });

  it("clamps out-of-range values", () => {
    render(<ProgressBar value={130} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });
});
