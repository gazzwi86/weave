import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TextArea } from "./TextArea";

describe("TextArea", () => {
  it("wires label to the textarea", () => {
    render(<TextArea label="Definition" />);
    expect(screen.getByRole("textbox", { name: "Definition" }).tagName).toBe("TEXTAREA");
  });

  it("marks errors with aria-invalid and danger border", () => {
    render(<TextArea label="Definition" error="Required." />);
    const area = screen.getByRole("textbox", { name: "Definition" });
    expect(area.getAttribute("aria-invalid")).toBe("true");
    expect(area.className).toContain("border-danger");
  });
});
