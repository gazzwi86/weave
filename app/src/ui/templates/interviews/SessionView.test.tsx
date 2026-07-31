import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { InterviewClaim, SessionDetail } from "@/lib/schemas/interviews";

import { SessionView, type SessionViewProps } from "./SessionView";

/**
 * SessionView — the live interview chat: transcript, claim cards, and a
 * finish/outcome switch. Pure props, so every branch is reachable by prop
 * combination: complete vs. in-progress, wikiDraft present/absent, claims
 * pending/confirmed/rejected, and the pending-claim / finishing disabled gates.
 */

const claim = (over: Partial<InterviewClaim> = {}): InterviewClaim => ({
  id: "c1",
  sentence: "Square POS serves the till.",
  confidence: 0.92,
  band: "High",
  technique: "5 whys",
  utterance: "u1",
  status: "pending",
  ...over,
});

const session = (over: Partial<SessionDetail> = {}): SessionDetail => ({
  id: "s1",
  topic: "Till workflow",
  technique: "laddering",
  experimental: false,
  status: "in_progress",
  transcript: [{ who: "ai", text: "What does the till connect to?" }],
  claims: [],
  ...over,
});

const BASE: SessionViewProps = {
  session: session(),
  sending: false,
  onSend: vi.fn(),
  onClaimAction: vi.fn(),
  onFinish: vi.fn(),
  finishing: false,
  onBack: vi.fn(),
};

describe("SessionView", () => {
  it("shows the chat input and Finish while the session is in progress", () => {
    render(<SessionView {...BASE} />);
    expect(screen.queryByRole("textbox")).not.toBeNull();
    expect(screen.queryByText("Finish")).not.toBeNull();
    expect(screen.queryByText("Session complete")).toBeNull();
  });

  it("sending a message calls onSend with the typed text", () => {
    const onSend = vi.fn();
    render(<SessionView {...BASE} onSend={onSend} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "The register." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith("The register.");
  });

  it("shows the experimental pill only for an experimental technique", () => {
    const { rerender } = render(
      <SessionView {...BASE} session={session({ experimental: false })} />,
    );
    expect(screen.queryByText("Experimental")).toBeNull();
    rerender(<SessionView {...BASE} session={session({ experimental: true })} />);
    expect(screen.queryByText("Experimental")).not.toBeNull();
  });

  it("finish is disabled (aria-disabled) while finishing, and clickable otherwise", () => {
    const onFinish = vi.fn();
    const { rerender } = render(
      <SessionView {...BASE} onFinish={onFinish} finishing={false} />,
    );
    const finish = screen.getByText("Finish").closest("button");
    expect(finish?.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(screen.getByText("Finish"));
    expect(onFinish).toHaveBeenCalledTimes(1);

    rerender(<SessionView {...BASE} onFinish={onFinish} finishing />);
    expect(
      screen.getByText("Finish").closest("button")?.getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("renders no claim list when there are no claims", () => {
    render(<SessionView {...BASE} session={session({ claims: [] })} />);
    expect(screen.queryByText("Claims to confirm")).toBeNull();
  });

  it("a pending claim's Confirm/Reject are gated while that claim is pending an action", () => {
    const onClaimAction = vi.fn();
    render(
      <SessionView
        {...BASE}
        session={session({ claims: [claim({ status: "pending" })] })}
        onClaimAction={onClaimAction}
        pendingClaimIds={new Set(["c1"])}
      />,
    );
    const confirm = screen.getByText("Confirm").closest("button");
    expect(confirm?.getAttribute("aria-disabled")).toBe("true");
    // Gated means inert, not merely styled — clicking it must not call back.
    fireEvent.click(screen.getByText("Reject"));
    expect(onClaimAction).not.toHaveBeenCalled();
  });

  it("a pending claim not in pendingClaimIds is clickable", () => {
    const onClaimAction = vi.fn();
    render(
      <SessionView
        {...BASE}
        session={session({ claims: [claim({ status: "pending" })] })}
        onClaimAction={onClaimAction}
        pendingClaimIds={new Set()}
      />,
    );
    expect(
      screen.getByText("Confirm").closest("button")?.getAttribute("aria-disabled"),
    ).toBeNull();
    fireEvent.click(screen.getByText("Reject"));
    expect(onClaimAction).toHaveBeenCalledWith("c1", "reject");
  });

  it("a confirmed claim shows the Confirmed pill, not the action buttons", () => {
    render(
      <SessionView
        {...BASE}
        session={session({ claims: [claim({ status: "confirmed" })] })}
      />,
    );
    expect(screen.queryByText("Confirmed")).not.toBeNull();
    expect(screen.queryByText("Confirm")).toBeNull();
  });

  it("a rejected claim shows the Rejected pill", () => {
    render(
      <SessionView
        {...BASE}
        session={session({ claims: [claim({ status: "rejected" })] })}
      />,
    );
    expect(screen.queryByText("Rejected")).not.toBeNull();
  });

  it("on complete with a wiki draft, shows the draft text and no input", () => {
    render(
      <SessionView
        {...BASE}
        session={session({ status: "complete" })}
        wikiDraft="## Till workflow\nThe till connects to Square POS."
      />,
    );
    expect(screen.queryByText("Session complete")).not.toBeNull();
    expect(screen.queryByText(/Till workflow/)).not.toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("on complete with no wiki draft, says none was produced", () => {
    render(
      <SessionView
        {...BASE}
        session={session({ status: "complete" })}
        wikiDraft={null}
      />,
    );
    expect(screen.queryByText("No wiki draft was produced.")).not.toBeNull();
  });

  it("on complete with wikiDraft undefined, also falls back to no-draft copy", () => {
    render(
      <SessionView
        {...BASE}
        session={session({ status: "complete" })}
        wikiDraft={undefined}
      />,
    );
    expect(screen.queryByText("No wiki draft was produced.")).not.toBeNull();
  });

  it("Back calls onBack", () => {
    const onBack = vi.fn();
    render(<SessionView {...BASE} onBack={onBack} />);
    fireEvent.click(screen.getByText("← Back"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
