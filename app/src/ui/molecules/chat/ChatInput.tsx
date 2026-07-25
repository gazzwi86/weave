"use client";

import { useState } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * ChatInput — the pill-shaped chat input bar (mock `.cp-input` + `.ask-go`
 * gradient send button). Submits on Enter or the send button; empty and
 * whitespace-only messages are ignored; clears itself after submit.
 */
export interface ChatInputProps {
  onSubmit: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Accessible name for the text input. */
  label?: string;
  className?: string;
}

export function ChatInput({
  onSubmit,
  disabled = false,
  placeholder = "Describe a change or ask about this page…",
  label = "Message",
  className,
}: Readonly<ChatInputProps>) {
  const [text, setText] = useState("");

  return (
    <form
      className={cx(
        "flex items-center gap-2 rounded-full border border-border-strong bg-raised py-1 pl-3.5 pr-[5px] focus-within:border-accent",
        disabled && "opacity-50",
        className,
      )}
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = text.trim();
        if (!trimmed) return;
        onSubmit(trimmed);
        setText("");
      }}
    >
      <input
        aria-label={label}
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="min-w-0 flex-1 border-none bg-transparent text-md text-text outline-none placeholder:text-text-subtle disabled:cursor-not-allowed"
      />
      <button
        type="submit"
        aria-label="Send"
        disabled={disabled}
        className="flex h-[30px] w-[30px] flex-none cursor-pointer items-center justify-center rounded-full border-none bg-accent-gradient text-on-accent transition-transform duration-150 hover:scale-110 disabled:cursor-not-allowed disabled:hover:scale-100"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
    </form>
  );
}
