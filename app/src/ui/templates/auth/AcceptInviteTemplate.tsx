"use client";

import { Icon } from "@ui/atoms/Icon";

import { AuthScreen } from "./AuthScreen";

/**
 * AcceptInviteTemplate — the landing screen for an invite link
 * (`/accept-invite?id=…`, src/app/(auth)/accept-invite/page.tsx). Pure
 * presentation over one `status`; the container owns the state machine
 * (missing id → no session → accepting → error/done) because "what to show"
 * depends on Better Auth session + `organization.acceptInvitation`, both of
 * which only exist client-side.
 */
export type AcceptInviteStatus =
  "missing-id" | "loading" | "signed-out" | "accepting" | "error" | "done";

export interface AcceptInviteTemplateProps {
  status: AcceptInviteStatus;
  /** Set only on `status === "error"`. */
  error?: string;
  /** `/sign-in?next=…` / `/sign-up?next=…` — container builds the round trip. */
  signInHref: string;
  signUpHref: string;
  onContinue: () => void;
}

const HEADS: Record<AcceptInviteStatus, string> = {
  "missing-id": "This invite link is broken",
  loading: "One moment",
  "signed-out": "Sign in to accept",
  accepting: "Joining the workspace",
  error: "Could not accept the invite",
  done: "You’re in",
};

export function AcceptInviteTemplate({
  status,
  error,
  signInHref,
  signUpHref,
  onContinue,
}: Readonly<AcceptInviteTemplateProps>) {
  return (
    <AuthScreen>
      <div className="text-center">
        <span className="mx-auto mt-4 flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Icon name={status === "done" ? "check-all" : "msg"} size={22} />
        </span>
        <h2 className="mt-3 mb-1 text-[22px] font-bold tracking-[-0.01em]">
          {HEADS[status]}
        </h2>

        {status === "missing-id" && (
          <p className="text-[13.5px] leading-[1.6] text-text-muted">
            The link is missing its invite id. Ask whoever invited you to resend it.
          </p>
        )}

        {(status === "loading" || status === "accepting") && (
          <p className="text-[13.5px] leading-[1.6] text-text-muted">
            {status === "accepting" ? "Accepting your invite…" : "Checking your session…"}
          </p>
        )}

        {status === "signed-out" && (
          <>
            <p className="mb-2 text-[13.5px] leading-[1.6] text-text-muted">
              Sign in — or create an account, if this email is new here — to accept the
              invite.
            </p>
            <a
              href={signInHref}
              className="mt-3.5 block w-full rounded-[8px] bg-accent-gradient px-[22px] py-2.5 text-[14.5px] font-semibold text-on-accent transition-[filter] hover:brightness-110"
            >
              Sign in
            </a>
            <a
              href={signUpHref}
              className="mt-3 block text-[13px] font-semibold text-accent hover:underline"
            >
              Create an account
            </a>
          </>
        )}

        {status === "error" && (
          <p className="text-[13.5px] leading-[1.6] text-text-muted">
            {error ?? "Something went wrong."}
          </p>
        )}

        {status === "done" && (
          <>
            <p className="mb-2 text-[13.5px] leading-[1.6] text-text-muted">
              You’ve joined the workspace.
            </p>
            <button
              type="button"
              onClick={onContinue}
              className="mt-3.5 w-full rounded-[8px] bg-accent-gradient px-[22px] py-2.5 text-[14.5px] font-semibold text-on-accent transition-[filter] hover:brightness-110"
            >
              Go to Members
            </button>
          </>
        )}
      </div>
    </AuthScreen>
  );
}
