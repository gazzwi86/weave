"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import "./motion.css";

/**
 * ToastProvider + useToast — the mock's `toast(type, msg, actionLabel, actionFn)`
 * pattern (`.toast-stack`, bottom-right fixed stack). Success / error / info,
 * optional inline action button, auto-dismiss after 5.2s, animated exit.
 */
export type ToastType = "success" | "error" | "info";

export interface ToastOptions {
  /** Inline action label, e.g. "Undo" or "Open Glossary". */
  actionLabel?: string;
  /** Runs after the toast dismisses itself when the action is clicked. */
  onAction?: () => void;
  /** Auto-dismiss delay — defaults to the mock's 5200ms. */
  durationMs?: number;
}

interface ToastRecord extends ToastOptions {
  id: number;
  type: ToastType;
  message: string;
  out: boolean;
}

interface ToastContextValue {
  toast: (type: ToastType, message: string, options?: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

const DEFAULT_DURATION_MS = 5200;
const OUT_ANIMATION_MS = 300;

/* Module-level list updaters keep the provider's callbacks shallow. */
const markOut = (id: number) => (list: ToastRecord[]) =>
  list.map((t) => (t.id === id ? { ...t, out: true } : t));
const remove = (id: number) => (list: ToastRecord[]) =>
  list.filter((t) => t.id !== id);

/* mock `.toast.{type} .t-icon` backgrounds + icon colors */
const TYPE_ICON_CLASSES: Record<ToastType, string> = {
  success: "bg-success/15 text-success",
  error: "bg-danger/15 text-danger",
  info: "bg-accent-soft text-accent",
};

const TYPE_ICON_PATHS: Record<ToastType, ReactNode> = {
  success: <path d="M20 6 9 17l-5-5" />,
  error: <path d="M18 6 6 18M6 6l12 12" />,
  info: (
    <>
      <path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z" />
      <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9Z" />
    </>
  ),
};

function ToastCard({
  record,
  onDismiss,
}: Readonly<{ record: ToastRecord; onDismiss: (id: number) => void }>) {
  const { id, type, message, actionLabel, onAction, out } = record;
  return (
    <div
      className={`glass flex max-w-[380px] items-center gap-2.5 px-3.5 py-[11px] text-md text-text motion-reduce:animate-none ${
        out
          ? "animate-[toast-out_.3s_var(--ease-out)_forwards]"
          : "animate-[toast-in_.25s_var(--ease-out)]"
      }`}
    >
      <span
        aria-hidden
        className={`flex h-6 w-6 flex-none items-center justify-center rounded-[7px] ${TYPE_ICON_CLASSES[type]}`}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {TYPE_ICON_PATHS[type]}
        </svg>
      </span>
      <span className="flex-1 leading-[1.45]">{message}</span>
      {actionLabel !== undefined && (
        <button
          type="button"
          className="px-0.5 text-[13px] font-semibold text-accent"
          onClick={() => {
            onDismiss(id);
            onAction?.();
          }}
        >
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        className="flex h-6 w-6 flex-none items-center justify-center rounded-md text-text-muted transition-colors hover:bg-hover hover:text-text"
        onClick={() => onDismiss(id)}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

export function ToastProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    // Two-step exit: flag `out` for the exit animation, then drop the record.
    setToasts(markOut(id));
    setTimeout(() => setToasts(remove(id)), OUT_ANIMATION_MS);
  }, []);

  const toast = useCallback(
    (type: ToastType, message: string, options?: ToastOptions) => {
      const id = nextId.current++;
      setToasts((list) => [
        ...list,
        { id, type, message, out: false, ...options },
      ]);
      // ponytail: timers aren't cleared on unmount — the provider lives for the app's lifetime.
      setTimeout(() => dismiss(id), options?.durationMs ?? DEFAULT_DURATION_MS);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="fixed right-5 bottom-5 z-[400] flex flex-col items-end gap-2"
      >
        {toasts.map((t) => (
          <ToastCard key={t.id} record={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
