import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DisclosureBanner } from "./DisclosureBanner";

describe("DisclosureBanner", () => {
  it("renders an accent-tinted note with the disclosure text", () => {
    render(
      <DisclosureBanner>You’re talking to Weave’s interviewer — an AI.</DisclosureBanner>,
    );
    const note = screen.getByRole("note");
    expect(note.textContent).toContain("You’re talking to Weave’s interviewer");
    expect(note.className).toContain("bg-accent-soft");
  });
});
