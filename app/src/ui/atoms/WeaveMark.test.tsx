import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WeaveMark } from "./WeaveMark";

describe("WeaveMark", () => {
  it("renders an accessible brand image at the requested size", () => {
    render(<WeaveMark size={44} />);
    const mark = screen.getByRole("img", { name: "Weave" });
    expect(mark.getAttribute("width")).toBe("44");
  });

  it("keeps gradient ids unique across instances", () => {
    const { container } = render(
      <>
        <WeaveMark />
        <WeaveMark />
      </>,
    );
    const ids = [...container.querySelectorAll("linearGradient")].map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
