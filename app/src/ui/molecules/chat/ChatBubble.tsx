import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * ChatBubble — one message in a chat thread (mock `.cp-msg.user` / `.cp-msg.ai`).
 * Children are free-form: prose, or a mutation card slot (the card component is
 * owned elsewhere — pass it as a ReactNode).
 */
export type ChatRole = "user" | "assistant";

const ROLE_CLASSES: Record<ChatRole, string> = {
  user: "self-end bg-accent-soft text-text border border-accent/35 rounded-br-sm",
  assistant:
    "self-start bg-surface border border-border text-text-muted rounded-bl-sm [&_b]:text-text [&_strong]:text-text",
};

export interface ChatBubbleProps {
  role: ChatRole;
  /** Small mono kicker above the text — e.g. "interviewer · b0" or "Ben Melbourne · b1" (transcript provenance ids). */
  label?: string;
  children: ReactNode;
  className?: string;
}

export function ChatBubble({
  role,
  label,
  children,
  className,
}: Readonly<ChatBubbleProps>) {
  return (
    <div
      data-role={role}
      className={cx(
        "max-w-[88%] rounded-xl px-3 py-2 text-md leading-[1.55]",
        ROLE_CLASSES[role],
        className,
      )}
    >
      {label !== undefined && (
        <span className="mb-0.5 block font-mono text-2xs text-text-subtle">{label}</span>
      )}
      {children}
    </div>
  );
}
