import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TextInput } from "./TextInput";

describe("TextInput", () => {
  it("wires label to input", () => {
    render(<TextInput label="Name" />);
    expect(screen.getByRole("textbox", { name: "Name" })).toBeDefined();
  });

  it("shows helper text and links it via aria-describedby", () => {
    render(<TextInput label="Aka" helperText="Synonyms help search." />);
    const input = screen.getByRole("textbox", { name: "Aka" });
    const help = screen.getByText("Synonyms help search.");
    expect(input.getAttribute("aria-describedby")).toBe(help.id);
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });

  it("error replaces helper and sets aria-invalid", () => {
    render(<TextInput label="Definition" helperText="hint" error="Required." />);
    const input = screen.getByRole("textbox", { name: "Definition" });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText("hint")).toBeNull();
    expect(input.getAttribute("aria-describedby")).toBe(screen.getByText("Required.").id);
  });
});
