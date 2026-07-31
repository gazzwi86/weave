"use client";

import { useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";

import { TextArea } from "@ui/atoms/TextArea";
import { useModalDialog } from "@ui/organisms/feedback/useModalDialog";
import "@ui/organisms/feedback/motion.css";

/**
 * RejectReasonModal — replaces `window.prompt` for the required reject reason
 * (ProposalDetail's ChangeRow `onReject`). Same native `<dialog>` chrome as
 * `ConfirmModal` (focus trap, Esc, focus return come from `showModal()` for free)
 * with a required text field in place of a static consequence sentence, since a
 * reject reason is exactly what `window.prompt` collected, just accessibly.
 *
 * Refuses an empty reason, same as the prompt did — the button never fires
 * `onConfirm` for a blank string, and Esc / Cancel closes with no confirm at all.
 */
export interface RejectReasonModalProps {
  open: boolean;
  /** e.g. `"Oat milk supplier" — new supplier portal`. */
  subject: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

const CANCEL_BTN =
  "rounded-[7px] border border-border-strong bg-hover px-3.5 py-2 text-md font-semibold text-text transition-colors hover:border-accent";
const DANGER_BTN =
  "rounded-[7px] bg-danger px-4 py-2 text-md font-semibold text-white transition-[filter] hover:brightness-110";

export function RejectReasonModal({
  open,
  subject,
  onConfirm,
  onClose,
}: Readonly<RejectReasonModalProps>) {
  const ref = useModalDialog(open);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();

  // Reset on close (not on open, to dodge the set-state-in-effect lint rule) so a
  // prior rejection's text never leaks into the next one — by the time this reopens,
  // the previous close already cleared it.
  const close = () => {
    setReason("");
    setError(undefined);
    onClose();
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) close();
  };

  const submit = () => {
    const trimmed = reason.trim();
    if (trimmed === "") {
      setError("Say why this change is rejected — the reason is required.");
      return;
    }
    onConfirm(trimmed);
    close();
  };

  return (
    <dialog
      ref={ref}
      onClose={() => {
        if (open) close();
      }}
      onClick={handleBackdropClick}
      onKeyDown={(event: KeyboardEvent<HTMLDialogElement>) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
      aria-label={`Reject ${subject}`}
      className="glass m-auto w-[460px] max-w-[calc(100%-40px)] p-[20px_22px] text-text backdrop:bg-[rgb(6_10_18/0.6)] backdrop:backdrop-blur-[2px] open:animate-[pop-in_.18s_var(--ease-out)] motion-reduce:animate-none"
    >
      <h2 className="mb-2 text-[16px] font-semibold">Reject &ldquo;{subject}&rdquo;</h2>
      <p className="mb-3 text-md leading-[1.55] text-text-muted">
        This claim stays off the graph. The reason is recorded on the change and shown to
        whoever staged it.
      </p>
      <TextArea
        label="Reason *"
        placeholder="Why this claim is rejected"
        value={reason}
        error={error}
        rows={3}
        autoFocus
        onChange={(event) => {
          setReason(event.target.value);
          if (error !== undefined && event.target.value.trim() !== "")
            setError(undefined);
        }}
        className="mb-4"
      />
      <div className="flex justify-end gap-2">
        <button type="button" className={CANCEL_BTN} onClick={close}>
          Cancel
        </button>
        <button type="button" className={DANGER_BTN} onClick={submit}>
          Reject
        </button>
      </div>
    </dialog>
  );
}
