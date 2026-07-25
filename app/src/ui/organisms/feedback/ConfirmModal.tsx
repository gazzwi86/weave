"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

import { useModalDialog } from "./useModalDialog";
import "./motion.css";

/**
 * ConfirmModal — the mock's shared `#confirm-modal` (`.modal-wrap` > `.modal.glass`).
 * Every destructive action routes here: title with a danger swatch, consequence
 * body, Cancel + a verb button (`.btn-danger`). Native <dialog> supplies the
 * focus trap, Esc handling and focus return.
 *
 * Modal-vs-aside rule from the form-to-aside sweep: real data-entry forms moved
 * to `Drawer` (aside) — confirmation/destructive prompts and search-picker
 * flows (attach/relate/wikilink search) stay as centered modals like this one.
 * New destructive or confirm-style UI should reuse this component, not a Drawer.
 */
export interface ConfirmModalProps {
  open: boolean;
  /** e.g. `Delete term “Par level”?` */
  title: string;
  /** The consequence sentence(s). */
  body: ReactNode;
  /** The verb on the confirm button — mock defaults to "Delete". */
  confirmLabel?: string;
  /** Red treatment (trash swatch + `.btn-danger`). Default true — the mock's confirm is destructive. */
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

// ponytail: private button classes — swap to @ui/atoms Button variants once the atoms agent lands a danger variant.
const CANCEL_BTN =
  "rounded-[7px] border border-border-strong bg-hover px-3.5 py-2 text-md font-semibold text-text transition-colors hover:border-accent";
const DANGER_BTN =
  "rounded-[7px] bg-danger px-4 py-2 text-md font-semibold text-white transition-[filter] hover:brightness-110";
const ACCENT_BTN =
  "rounded-[7px] bg-accent-gradient px-4 py-2 text-md font-semibold text-on-accent transition-[filter] hover:brightness-110";

export function ConfirmModal({
  open,
  title,
  body,
  confirmLabel = "Delete",
  danger = true,
  onConfirm,
  onClose,
}: Readonly<ConfirmModalProps>) {
  const ref = useModalDialog(open);

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    // A click on the ::backdrop targets the <dialog> itself.
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      ref={ref}
      onClose={() => {
        // Fires on Esc (native cancel) — but not on our programmatic close,
        // where `open` is already false and the parent already knows.
        if (open) onClose();
      }}
      onClick={handleBackdropClick}
      onKeyDown={(event: KeyboardEvent<HTMLDialogElement>) => {
        // Explicit Esc handling — the native cancel event is not fired by
        // synthetic keyboards, and this keeps the controlled `open` prop
        // authoritative either way.
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      className="glass m-auto w-[420px] max-w-[calc(100%-40px)] p-[20px_22px] text-text backdrop:bg-[rgb(6_10_18/0.6)] backdrop:backdrop-blur-[2px] open:animate-[pop-in_.18s_var(--ease-out)] motion-reduce:animate-none"
    >
      <h2 className="mb-2 flex items-center gap-2.5 text-[16px] font-semibold">
        {danger && (
          <span
            aria-hidden
            className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[7px] bg-danger/15 text-danger"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M10 11v6M14 11v6" />
            </svg>
          </span>
        )}
        {title}
      </h2>
      <p className="mb-4 text-md leading-[1.55] text-text-muted">{body}</p>
      <div className="flex justify-end gap-2">
        <button type="button" className={CANCEL_BTN} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? DANGER_BTN : ACCENT_BTN}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
