import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Skeleton } from "./Skeleton";

describe("Skeleton", () => {
  it("is hidden from assistive tech and pulses", () => {
    const { container } = render(<Skeleton />);
    const sk = container.firstElementChild as HTMLElement;
    expect(sk.getAttribute("aria-hidden")).toBe("true");
    expect(sk.className).toContain("animate-pulse");
    expect(sk.style.width).toBe("100%");
  });

  it("accepts numeric dimensions", () => {
    const { container } = render(<Skeleton width={240} height={64} />);
    const sk = container.firstElementChild as HTMLElement;
    expect(sk.style.width).toBe("240px");
    expect(sk.style.height).toBe("64px");
  });
});
