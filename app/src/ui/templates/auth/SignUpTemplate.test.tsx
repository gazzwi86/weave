import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SignUpTemplate } from "./SignUpTemplate";

describe("SignUpTemplate", () => {
  it("offers a way back to sign in that reads as one", () => {
    const onSignIn = vi.fn();
    render(<SignUpTemplate onSubmit={vi.fn()} onSignIn={onSignIn} />);

    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(onSignIn).toHaveBeenCalledOnce();
  });
});
