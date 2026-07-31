"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

import { useModalDialog } from "./useModalDialog";
import "./motion.css";

/**
 * Drawer — the mock's right-sliding `.drawer` family (edit drawer 440px,
 * publish/rule drawers 480px, `.drawer.doc` 640px) with dimmed backdrop,
 * `.drawer-head` (optional icon tile + title + close), scrolling body and
 * optional `.drawer-foot` action row. Native <dialog> handles focus + Esc.
 */
export type DrawerSize = "md" | "lg" | "xl";

const SIZE_CLASSES: Record<DrawerSize, string> = {
  md: "w-[440px]",
  lg: "w-[480px]",
  xl: "w-[640px]",
};

export interface DrawerProps {
  open: boolean;
  title: string;
  /** 28px `.fh-icon` tile before the title — caller supplies bg/color context. */
  icon?: ReactNode;
  size?: DrawerSize;
  /** `.drawer-foot` action row (right-aligned). */
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function Drawer({
  open,
  title,
  icon,
  size = "md",
  footer,
  onClose,
  children,
}: Readonly<DrawerProps>) {
  const ref = useModalDialog(open);

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    // A click on the ::backdrop targets the <dialog> itself.
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      ref={ref}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={handleBackdropClick}
      onKeyDown={(event: KeyboardEvent<HTMLDialogElement>) => {
        // Explicit Esc handling — see ConfirmModal; keeps `open` authoritative.
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      className={`m-0 ml-auto h-dvh max-h-none max-w-[92vw] flex-col border-l border-border-strong bg-overlay p-0 text-text shadow-[-18px_0_50px_rgb(4_7_13/0.5)] backdrop:bg-[rgb(6_9_15/0.55)] backdrop:animate-[fade-in_.15s_var(--ease-out)] open:flex open:animate-[drawer-in_.25s_var(--ease-out)] motion-reduce:animate-none ${SIZE_CLASSES[size]}`}
    >
      <header className="flex flex-none items-center gap-2.5 border-b border-border px-5 py-4">
        {icon !== undefined && (
          <span
            aria-hidden
            className="flex h-7 w-7 flex-none items-center justify-center rounded-[8px]"
          >
            {icon}
          </span>
        )}
        <h2 className="flex-1 text-[15px] font-semibold">{title}</h2>
        <button
          type="button"
          aria-label="Close"
          className="flex h-7 w-7 flex-none items-center justify-center rounded-sm text-text-muted transition-colors hover:bg-hover hover:text-text"
          onClick={onClose}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </header>
      {/*
        Render the body only while open. A native `<dialog>` without `open` is
        `display:none`, not unmounted, so anything inside a closed drawer stays in
        the DOM while being unfocusable and unreadable — a permission-gated control
        then reports as gated but fails the "focusable, says why" rule, and the
        accessibility sweep catches it. CommandPalette carries the same guard for
        the same reason.
      */}
      {open && (
        <>
          <div className="flex-1 overflow-y-auto px-5 py-[18px]">{children}</div>
          {footer !== undefined && (
            <footer className="flex flex-none justify-end gap-2 border-t border-border px-5 py-3.5">
              {footer}
            </footer>
          )}
        </>
      )}
    </dialog>
  );
}
