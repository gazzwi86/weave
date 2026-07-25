import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ChatInput } from "./ChatInput";

describe("ChatInput", () => {
  it("submits trimmed text and clears the field", () => {
    const onSubmit = vi.fn();
    render(<ChatInput onSubmit={onSubmit} label="Answer" />);
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Answer" });
    fireEvent.change(input, { target: { value: "  Counts first.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSubmit).toHaveBeenCalledWith("Counts first.");
    expect(input.value).toBe("");
  });

  it("ignores empty and whitespace-only submits", () => {
    const onSubmit = vi.fn();
    render(<ChatInput onSubmit={onSubmit} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("disables the input and send button when disabled", () => {
    render(<ChatInput onSubmit={vi.fn()} disabled />);
    expect(screen.getByRole<HTMLInputElement>("textbox").disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(
      true,
    );
  });
});
