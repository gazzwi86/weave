"use client";

import { useState } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Button } from "@ui/atoms/Button";
import { Pill } from "@ui/atoms/Pill";
import { BeatRail } from "@ui/molecules/beat-rail/BeatRail";
import { ChatBubble } from "@ui/molecules/chat/ChatBubble";
import { ChatInput } from "@ui/molecules/chat/ChatInput";
import { ChatThread } from "@ui/molecules/chat/ChatThread";
import { DisclosureBanner } from "@ui/molecules/chat/DisclosureBanner";

import type { InterviewRequest, InterviewsResponse } from "@/lib/schemas/interviews";

type SessionMessage = InterviewsResponse["session"]["transcript"][number];

import { RichText } from "./RichText";
import { SESSION_BEATS, TEACHBACK_REPLY } from "./interviewsData";
import { StatusPill } from "./StatusPill";

/**
 * SessionView — a live interview session (mock's `ivRenderSession`):
 * AI-disclosure banner, technique BeatRail, laddering transcript in a
 * ChatThread, and a ChatInput whose answer advances the session to the
 * teach-back beat with the AI's canned close.
 */
export interface SessionViewProps {
  request: InterviewRequest;
  transcript: readonly SessionMessage[];
  onBack: () => void;
}

export function SessionView({ request, transcript, onBack }: Readonly<SessionViewProps>) {
  const [messages, setMessages] = useState<readonly SessionMessage[]>(transcript);
  // The demo session sits mid-laddering-loop; answering advances to teach-back.
  const [beat, setBeat] = useState(2);

  const say = (text: string) => {
    setMessages((prev) => [
      ...prev,
      { who: "sme", text },
      { who: "ai", text: TEACHBACK_REPLY },
    ]);
    setBeat((b) => Math.max(b, 3));
  };

  const sme = request.smes[0] ?? "SME";

  return (
    <div>
      <Button className="mb-3" onClick={onBack}>
        ← All interviews
      </Button>
      <div className="flex flex-wrap items-center gap-2">
        <Avatar name={sme} size={22} />
        <b className="text-[15px]">{request.topic}</b>
        <StatusPill status={request.status} />
        {request.technique.map((t) => (
          <Pill key={t}>{t}</Pill>
        ))}
        <Pill>~15 min · resumable</Pill>
      </div>
      <DisclosureBanner className="mt-3">
        <b>You’re talking to Weave’s interviewer — an AI.</b> Your answers feed the model
        and the wiki as staged, reviewable changes with your name attached (
        <span className="font-mono text-2xs">prov:wasAttributedTo</span>). Flag anything
        as off-record and it stays out.
      </DisclosureBanner>
      <BeatRail beats={SESSION_BEATS} current={beat} className="mt-3" />
      <div className="mt-3 overflow-hidden rounded-lg border border-border bg-surface">
        <ChatThread label="Interview session" className="max-h-[440px]">
          {messages.map((m, i) => (
            <ChatBubble
              key={`${String(i)}-${m.text.slice(0, 24)}`}
              role={m.who === "sme" ? "user" : "assistant"}
            >
              <RichText html={m.text} />
            </ChatBubble>
          ))}
        </ChatThread>
        <ChatInput
          className="m-3.5 mt-2.5"
          label="Answer"
          placeholder={`Answer as ${sme}… (demo — press Enter to send)`}
          onSubmit={say}
        />
      </div>
    </div>
  );
}
