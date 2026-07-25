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

export function ChatThread({
  children,
  typing = false,
  label = "Conversation",
  className,
}: Readonly<ChatThreadProps>) {
  const ref = useRef<HTMLDivElement>(null);

  // Stick to the newest message whenever content changes.
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [children, typing]);

  return (
    <div
      ref={ref}
      role="log"
      aria-label={label}
      className={cx("flex flex-col gap-2.5 overflow-y-auto p-4", className)}
    >
      {children}
      {typing && <TypingDots />}
    </div>
  );
}
