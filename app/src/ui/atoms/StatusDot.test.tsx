import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StatusDot } from "./StatusDot";

describe("StatusDot", () => {
  it("is decorative (aria-hidden) without a label", () => {
    const { container } = render(<StatusDot color="#10b981" />);
    const dot = container.firstElementChild as HTMLElement;
    expect(dot.getAttribute("aria-hidden")).toBe("true");
    expect(dot.style.background).toBe("rgb(16, 185, 129)");
  });

  it("is announced as an image when labelled, and sizes", () => {
    render(<StatusDot color="#ef4444" label="Failing" size={12} />);
    const dot = screen.getByRole("img", { name: "Failing" });
    expect(dot.style.width).toBe("12px");
  });
});
