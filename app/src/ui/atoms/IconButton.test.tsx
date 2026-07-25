import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { IconButton } from "./IconButton";

describe("IconButton", () => {
  it("requires and uses aria-label, defaults type=button", () => {
    render(<IconButton aria-label="Notifications">x</IconButton>);
    const btn = screen.getByRole("button", { name: "Notifications" });
    expect(btn.getAttribute("type")).toBe("button");
  });

  it("renders active tint and badge dot", () => {
    const { container } = render(
      <IconButton aria-label="Bell" active showDot>
        x
      </IconButton>,
    );
    const btn = screen.getByRole("button", { name: "Bell" });
    expect(btn.className).toContain("bg-accent-soft");
    expect(container.querySelector(".bg-danger")).not.toBeNull();
  });

  it("fires onClick and honours size", () => {
    const onClick = vi.fn();
    render(
      <IconButton aria-label="Confirm" size="sm" onClick={onClick}>
        x
      </IconButton>,
    );
    const btn = screen.getByRole("button", { name: "Confirm" });
    expect(btn.className).toContain("w-[26px]");
    btn.click();
    expect(onClick).toHaveBeenCalledOnce();
  });
});
