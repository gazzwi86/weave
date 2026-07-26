"use client";

import type { ReactNode } from "react";

import "../../organisms/feedback/motion.css";

import { WeaveMark } from "@ui/atoms/WeaveMark";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

/**
 * AuthScreen — the mock's `.signout-screen` + `.auth-card` shell shared by
 * sign-in / sign-up / check-email: full-viewport bg, centered glass card with
 * the Weave mark. Mounts its own ToastProvider — the auth routes live outside
 * the workspace chrome (mock only, no real auth).
 */
export function AuthScreen({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ToastProvider>
      <div className="fixed inset-0 z-[500] flex items-center justify-center overflow-y-auto bg-bg text-text animate-[fade-in_.2s_var(--ease-out)] motion-reduce:animate-none">
        {/* `main`, not `div`: the auth routes have no shell, so without a
            landmark every word on the page sits outside one (axe `region`). */}
        <main className="glass my-6 w-[400px] max-w-[calc(100%-48px)] px-9 py-9 animate-[pop-in_.22s_var(--ease-out)] motion-reduce:animate-none">
          <WeaveMark size={44} className="mx-auto block" />
          {children}
        </main>
      </div>
    </ToastProvider>
  );
}

/** Simple demo-grade email shape check — the mock's `authEmailOk`, regex-free. */
export const emailLooksValid = (value: string): boolean => {
  const v = value.trim();
  const at = v.indexOf("@");
  const dot = v.lastIndexOf(".");
  return at > 0 && dot > at + 1 && dot < v.length - 1 && !v.includes(" ");
};
