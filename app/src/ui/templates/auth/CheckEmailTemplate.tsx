"use client";

import { Icon } from "@ui/atoms/Icon";

import { AuthScreen } from "./AuthScreen";

/**
 * CheckEmailTemplate — the mock's `#auth-check` view after sign-up: the
 * confirmation-link message with a demo "Open the link" button (in the real
 * flow that button lives in the inbox).
 */
export interface CheckEmailTemplateProps {
  email: string;
  /** The demo confirmation click — container completes the faked session. */
  onComplete: () => void;
  /** "Wrong address?" — back to sign-up. */
  onWrongAddress: () => void;
}

export function CheckEmailTemplate({
  email,
  onComplete,
  onWrongAddress,
}: Readonly<CheckEmailTemplateProps>) {
  return (
    <AuthScreen>
      <div className="text-center">
        <span className="mx-auto mt-4 flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Icon name="msg" size={22} />
        </span>
        <h2 className="mt-3 mb-1 text-[22px] font-bold tracking-[-0.01em]">
          Check your email
        </h2>
        <p className="mb-2 text-[13.5px] leading-[1.6] text-text-muted">
          We sent a confirmation link to <b className="text-text">{email}</b>.
          <br />
          Open it to finish setting up your workspace.
        </p>
        <button
          type="button"
          className="mt-3.5 w-full rounded-[8px] bg-accent-gradient px-[22px] py-2.5 text-[14.5px] font-semibold text-on-accent transition-[filter] hover:brightness-110"
          onClick={onComplete}
        >
          Open the link (demo)
        </button>
        <p className="mt-3 text-[13px] text-text-muted">
          In the real flow this button lives in your inbox.{" "}
          <button
            type="button"
            className="cursor-pointer font-semibold text-accent hover:underline"
            onClick={onWrongAddress}
          >
            Wrong address?
          </button>
        </p>
      </div>
    </AuthScreen>
  );
}
