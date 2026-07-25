import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";

describe("Button", () => {
  it("renders its label and defaults to type=button", () => {
    render(<Button>Mark all read</Button>);
    const btn = screen.getByRole("button", { name: "Mark all read" });
    expect(btn.getAttribute("type")).toBe("button");
  });

  it("applies variant and size classes", () => {
    render(
      <Button variant="gradient" size="md">
        Publish
      </Button>,
    );
    const btn = screen.getByRole("button", { name: "Publish" });
    expect(btn.className).toContain("bg-accent-gradient");
    expect(btn.className).toContain("h-8");
  });

  it("defaults to the ghost variant", () => {
    render(<Button>Ghost</Button>);
    expect(screen.getByRole("button", { name: "Ghost" }).className).toContain(
      "border-border-strong",
    );
  });

  it("fires onClick when clicked", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Go</Button>);
    screen.getByRole("button", { name: "Go" }).click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("does not fire onClick when disabled", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Nope
      </Button>,
    );
    screen.getByRole("button", { name: "Nope" }).click();
    expect(onClick).not.toHaveBeenCalled();
  });
});
