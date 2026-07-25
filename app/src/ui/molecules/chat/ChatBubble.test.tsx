import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChatBubble } from "./ChatBubble";

describe("ChatBubble", () => {
  it("styles user bubbles right-aligned on the accent tint", () => {
    render(<ChatBubble role="user">Yep, go for it.</ChatBubble>);
    const bubble = screen.getByText("Yep, go for it.");
    expect(bubble.className).toContain("self-end");
    expect(bubble.className).toContain("bg-accent-soft");
  });

  it("styles assistant bubbles left-aligned on surface", () => {
    render(<ChatBubble role="assistant">Why does that order matter?</ChatBubble>);
    const bubble = screen.getByText("Why does that order matter?");
    expect(bubble.className).toContain("self-start");
    expect(bubble.className).toContain("bg-surface");
  });

  it("renders the mono provenance label when given", () => {
    render(
      <ChatBubble role="user" label="Ben Melbourne · b1">
        Base par is usage times lead time.
      </ChatBubble>,
    );
    expect(screen.getByText("Ben Melbourne · b1").className).toContain("font-mono");
  });

  it("accepts arbitrary children — the mutation-card slot", () => {
    render(
      <ChatBubble role="assistant">
        <div data-testid="mutation-card">ADD constraint</div>
      </ChatBubble>,
    );
    expect(screen.getByTestId("mutation-card")).toBeTruthy();
  });
});
