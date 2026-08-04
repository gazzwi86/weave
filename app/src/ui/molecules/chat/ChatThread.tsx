"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * ChatThread — scrollable message column (mock `.iv-thread` / `.cp-thread`).
 * Compose with `ChatBubble` children; `typing` appends the animated
 * three-dot placeholder (mock `.cp-typing`) while the assistant "streams".
 * Auto-sticks to the newest message.
 */
export interface ChatThreadProps {
  children: ReactNode;
  /** Show the assistant-is-typing placeholder after the last message. */
  typing?: boolean;
  /**
   * The assistant's reply as it streams in, before it is persisted — shown as
   * a live bubble in place of the dots once text starts arriving, so the
   * turn is read being written rather than just "something is happening".
   * Ignored while `typing` is false. Undefined/empty falls back to the dots.
   */
  draftText?: string;
  /**
   * What the interviewer is looking up right now, as a sentence ("Searching the
   * graph for refund…"). The probe reads the graph mid-turn, and a lookup writes
   * no draft text while it runs, so without this the thread shows three dots
   * through work it could be naming. Ignored while `typing` is false.
   */
  toolNote?: string;
  /** Accessible name for the log region. */
  label?: string;
  className?: string;
}

function TypingDots() {
  return (
    <span
      role="status"
      aria-label="Assistant is typing"
      className="flex gap-1 self-start px-[13px] py-[11px]"
    >
      {[0, 1, 2].map((i) => (
        <i
          key={i}
          aria-hidden
          className="h-[5px] w-[5px] animate-bounce rounded-full bg-text-subtle"
          style={{ animationDelay: `${String(i * 150)}ms` }}
        />
      ))}
    </span>
  );
}

/** The reply being written, in the same bubble shape as a settled `ChatBubble`
 * — swapped for the real transcript entry the moment the terminal `reply`
 * event lands, so nothing here is ever mistaken for the persisted turn. */
function DraftBubble({ text }: Readonly<{ text: string }>) {
  return (
    <div
      role="status"
      aria-label="Assistant is replying"
      className="max-w-[88%] self-start rounded-xl rounded-bl-sm border border-border bg-surface px-3 py-2 text-md leading-[1.55] text-text-muted"
    >
      {text}
    </div>
  );
}

/** The lookup in flight, in the thread's own margin — quieter than a bubble,
 * because it is what the interviewer is doing, not something it said. */
function ToolNote({ text }: Readonly<{ text: string }>) {
  return (
    <span
      role="status"
      className="self-start px-[13px] py-[6px] text-sm text-text-subtle italic"
    >
      {text}
    </span>
  );
}

export function ChatThread({
  children,
  typing = false,
  draftText,
  toolNote,
  label = "Conversation",
  className,
}: Readonly<ChatThreadProps>) {
  const ref = useRef<HTMLDivElement>(null);

  // Stick to the newest message whenever content changes.
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [children, typing, draftText, toolNote]);

  return (
    <div
      ref={ref}
      role="log"
      aria-label={label}
      className={cx("flex flex-col gap-2.5 overflow-y-auto p-4", className)}
    >
      {children}
      {typing && toolNote !== undefined && <ToolNote text={toolNote} />}
      {typing &&
        (draftText !== undefined && draftText.trim() !== "" ? (
          <DraftBubble text={draftText} />
        ) : (
          <TypingDots />
        ))}
    </div>
  );
}
