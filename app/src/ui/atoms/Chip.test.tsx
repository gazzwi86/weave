import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Chip } from "./Chip";

describe("Chip", () => {
  it("renders a plain chip with no remove button", () => {
    render(<Chip label="Card payment" />);
    expect(screen.getByText("Card payment")).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders a labelled remove button that fires onRemove", () => {
    const onRemove = vi.fn();
    render(<Chip label="kind = Process" onRemove={onRemove} />);
    screen.getByRole("button", { name: "Remove kind = Process" }).click();
    expect(onRemove).toHaveBeenCalledOnce();
  });
});
