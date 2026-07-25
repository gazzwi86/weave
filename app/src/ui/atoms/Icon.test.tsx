import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Icon, ICON_NAMES } from "./Icon";

describe("Icon", () => {
  it("renders an aria-hidden svg at the requested size", () => {
    const { container } = render(<Icon name="search" size={19} strokeWidth={2} />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("width")).toBe("19");
    expect(svg?.getAttribute("stroke-width")).toBe("2");
  });

  it("has drawable paths for every name in the set", () => {
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      expect(container.querySelector("svg")?.childElementCount).toBeGreaterThan(0);
      unmount();
    }
  });
});
