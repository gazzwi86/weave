import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { PermissionNote, gated } from "./PermissionNote";

describe("the permission gate", () => {
  it("renders nothing when the role may act", () => {
    const { container } = render(<PermissionNote id="g" reason={undefined} />);
    expect(container.textContent).toBe("");
    expect(gated(undefined, "g")).toEqual({});
  });

  it("renders the reason as real text, wired to the control by id", () => {
    render(
      <>
        <Button {...gated("A Steward merges proposals.", "g")}>Merge</Button>
        <PermissionNote id="g" reason="A Steward merges proposals." />
      </>,
    );
    const btn = screen.getByRole("button", { name: "Merge" });
    expect(btn.getAttribute("aria-describedby")).toBe("g");
    // Visible text, not a title attribute: keyboard and screen-reader users get
    // the same sentence a mouse user does.
    expect(screen.getByText("A Steward merges proposals.")).toBeTruthy();
  });

  it("keeps a gated button in the tab order (it is not `disabled`)", () => {
    render(<Button {...gated("A Steward merges proposals.", "g")}>Merge</Button>);
    const btn = screen.getByRole("button", { name: "Merge" });
    expect(btn.getAttribute("aria-disabled")).toBe("true");
    expect((btn as HTMLButtonElement).disabled).toBe(false);
    btn.focus();
    expect(document.activeElement).toBe(btn);
  });

  it("makes a gated Button inert — the click is swallowed, not just styled", () => {
    const onClick = vi.fn();
    render(
      <Button {...gated("A Steward merges proposals.", "g")} onClick={onClick}>
        Merge
      </Button>,
    );
    screen.getByRole("button", { name: "Merge" }).click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("makes a gated IconButton inert too", () => {
    const onClick = vi.fn();
    render(
      <IconButton
        aria-label="Retire shape"
        {...gated("An Owner.", "g")}
        onClick={onClick}
      >
        x
      </IconButton>,
    );
    screen.getByRole("button", { name: "Retire shape" }).click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("uses the design system's disabled cells, not opacity", () => {
    render(
      <Button variant="gradient" {...gated("An Owner.", "g")}>
        Merge
      </Button>,
    );
    const { className } = screen.getByRole("button", { name: "Merge" });
    expect(className).toContain("text-text-subtle");
    expect(className).toContain("bg-surface");
    // Opacity on text would drop it below AA (`disabled:opacity-50` stays for
    // genuinely-disabled buttons, but this control is not `disabled`), and the
    // gradient must not survive underneath the gated fill.
    expect(className).not.toContain(" opacity-50");
    expect(className).not.toContain("bg-accent-gradient");
  });
});
