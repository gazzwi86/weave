import "../../organisms/feedback/motion.css";

import { WeaveMark } from "@ui/atoms/WeaveMark";

/**
 * SignedOut — the mock's wave4b `.signout-screen`: full-viewport bg, centered
 * glass card with the Weave mark, headline, session message and a gradient
 * sign-back-in button.
 */
export interface SignedOutProps {
  /** Workspace display name, e.g. "Bellbird Coffee" — derived from data by the container. */
  workspaceName: string;
  onSignIn: () => void;
}

export function SignedOut({ workspaceName, onSignIn }: Readonly<SignedOutProps>) {
  return (
    <div className="fixed inset-0 z-[500] flex items-center justify-center bg-bg text-text animate-[fade-in_.2s_var(--ease-out)] motion-reduce:animate-none">
      <div className="glass w-[380px] max-w-[calc(100%-48px)] px-9 py-10 text-center animate-[pop-in_.22s_var(--ease-out)] motion-reduce:animate-none">
        <WeaveMark size={44} className="mx-auto block" />
        <h2 className="mt-[18px] mb-2 text-[22px] font-bold tracking-[-0.01em]">
          You&rsquo;re signed out
        </h2>
        <p className="mb-6 text-[14.5px] leading-[1.6] text-text-muted">
          Your session has ended. The {workspaceName} workspace is right where you left
          it.
        </p>
        {/* ponytail: private gradient button — swap to @ui/atoms Button (variant "gradient") once the atoms wave settles. */}
        <button
          type="button"
          className="rounded-[8px] bg-accent-gradient px-[22px] py-2.5 text-[14.5px] font-semibold text-on-accent transition-[filter] hover:brightness-110"
          onClick={onSignIn}
        >
          Sign back in
        </button>
      </div>
    </div>
  );
}
