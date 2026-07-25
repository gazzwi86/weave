import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Avatar, initialsOf } from "./Avatar";

describe("initialsOf", () => {
  it("takes the first letters of up to two words", () => {
    expect(initialsOf("Gareth Williams")).toBe("GW");
    expect(initialsOf("Priya")).toBe("P");
    expect(initialsOf("a b c")).toBe("AB");
  });
});

describe("Avatar", () => {
  it("renders person initials with an accessible name", () => {
    render(<Avatar name="Gareth Williams" />);
    const av = screen.getByRole("img", { name: "Gareth Williams" });
    expect(av.textContent).toBe("GW");
    expect(av.className).toContain("rounded-full");
  });

  it("renders agent variants as icon squares", () => {
    render(<Avatar name="Weave Assistant" variant="ai" />);
    const ai = screen.getByRole("img", { name: "Weave Assistant" });
    expect(ai.textContent).toBe("");
    expect(ai.className).toContain("rounded-[7px]");
    render(<Avatar name="supplier-sync" variant="mcp" size={36} />);
    expect(screen.getByRole("img", { name: "supplier-sync" }).style.width).toBe("36px");
  });
});
