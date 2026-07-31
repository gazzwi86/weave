import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AcceptInviteTemplate } from "./AcceptInviteTemplate";

/**
 * Pure presentation over one `status` — the container owns the state
 * machine (missing id → no session → accepting → error/done). This test
 * proves each of the six statuses renders its own heading and body, since
 * that switch is the entire component.
 */

const BASE = {
  signInHref: "/sign-in?next=%2Faccept-invite%3Fid%3Dabc",
  signUpHref: "/sign-up?next=%2Faccept-invite%3Fid%3Dabc",
  onContinue: vi.fn(),
};

describe("AcceptInviteTemplate", () => {
  it("shows the broken-link message when the invite id is missing", () => {
    render(<AcceptInviteTemplate status="missing-id" {...BASE} />);
    expect(screen.queryByText("This invite link is broken")).not.toBeNull();
    expect(screen.queryByText(/missing its invite id/)).not.toBeNull();
  });

  it("shows a checking-session message while loading", () => {
    render(<AcceptInviteTemplate status="loading" {...BASE} />);
    expect(screen.queryByText("One moment")).not.toBeNull();
    expect(screen.queryByText("Checking your session…")).not.toBeNull();
  });

  it("offers sign-in and sign-up links when signed out", () => {
    render(<AcceptInviteTemplate status="signed-out" {...BASE} />);
    expect(screen.queryByText("Sign in to accept")).not.toBeNull();
    const signIn = screen.getByText("Sign in");
    const signUp = screen.getByText("Create an account");
    expect(signIn.getAttribute("href")).toBe(BASE.signInHref);
    expect(signUp.getAttribute("href")).toBe(BASE.signUpHref);
  });

  it("shows an accepting message while joining", () => {
    render(<AcceptInviteTemplate status="accepting" {...BASE} />);
    expect(screen.queryByText("Joining the workspace")).not.toBeNull();
    expect(screen.queryByText("Accepting your invite…")).not.toBeNull();
  });

  it("shows the server's error message when one is given", () => {
    render(
      <AcceptInviteTemplate
        status="error"
        error="That invite already expired."
        {...BASE}
      />,
    );
    expect(screen.queryByText("Could not accept the invite")).not.toBeNull();
    expect(screen.queryByText("That invite already expired.")).not.toBeNull();
  });

  it("falls back to a generic message when the error has no detail", () => {
    render(<AcceptInviteTemplate status="error" {...BASE} />);
    expect(screen.queryByText("Something went wrong.")).not.toBeNull();
  });

  it("on done, calls onContinue when the Go to Members button is clicked", () => {
    const onContinue = vi.fn();
    render(<AcceptInviteTemplate status="done" {...BASE} onContinue={onContinue} />);
    expect(screen.queryByText("You’re in")).not.toBeNull();
    fireEvent.click(screen.getByText("Go to Members"));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
