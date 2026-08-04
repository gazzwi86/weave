import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChatBubble } from "./ChatBubble";
import { ChatThread } from "./ChatThread";

describe("ChatThread", () => {
  it("renders a labelled log region containing its messages", () => {
    render(
      <ChatThread label="Interview session">
        <ChatBubble role="user">Yep, go for it.</ChatBubble>
      </ChatThread>,
    );
    const log = screen.getByRole("log", { name: "Interview session" });
    expect(log.contains(screen.getByText("Yep, go for it."))).toBe(true);
  });

  it("shows the typing placeholder only when typing", () => {
    const { rerender } = render(<ChatThread>hi</ChatThread>);
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<ChatThread typing>hi</ChatThread>);
    expect(screen.getByRole("status", { name: "Assistant is typing" })).toBeTruthy();
  });

  it("names the graph lookup in flight, so a silent stretch is not read as a stall", () => {
    const { rerender } = render(<ChatThread typing>hi</ChatThread>);
    expect(screen.queryByText(/Searching the graph/)).toBeNull();
    rerender(
      <ChatThread typing toolNote="Searching the graph for query: refund…">
        hi
      </ChatThread>,
    );
    expect(screen.getByText("Searching the graph for query: refund…")).toBeTruthy();
    // The dots stay: the lookup is progress toward a reply that has not started.
    expect(screen.getByRole("status", { name: "Assistant is typing" })).toBeTruthy();
    // Nothing shows when the thread is not waiting on a turn at all.
    rerender(
      <ChatThread toolNote="Searching the graph for query: refund…">hi</ChatThread>,
    );
    expect(screen.queryByText(/Searching the graph/)).toBeNull();
  });

  it("shows the streaming draft instead of the dots once text arrives", () => {
    const { rerender } = render(
      <ChatThread typing draftText="">
        hi
      </ChatThread>,
    );
    expect(screen.getByRole("status", { name: "Assistant is typing" })).toBeTruthy();
    rerender(
      <ChatThread typing draftText="Go on">
        hi
      </ChatThread>,
    );
    expect(
      screen.getByRole("status", { name: "Assistant is replying" }).textContent,
    ).toBe("Go on");
    expect(screen.queryByRole("status", { name: "Assistant is typing" })).toBeNull();
  });

  it("ignores draftText once typing stops", () => {
    render(
      <ChatThread typing={false} draftText="Go on">
        hi
      </ChatThread>,
    );
    expect(screen.queryByRole("status")).toBeNull();
  });
});
