"use client";

import { useState } from "react";

import { TextInput } from "@ui/atoms/TextInput";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import { AuthScreen, emailLooksValid } from "./AuthScreen";

/**
 * SignInTemplate — the mock's `#auth-signin` view: email + password with
 * inline validation, the standing bad-password error demo (password "wrong"),
 * SSO monogram buttons (Google / Microsoft / Okta) and the sign-up link.
 * Mock only — any other password "signs in" via `onSignIn`.
 */
export type SsoProvider = "Google" | "Microsoft" | "Okta";

export interface SignInTemplateProps {
  /** Prefilled work email — the mock ships gareth@bellbird.coffee. */
  defaultEmail?: string;
  /** Show the "You're signed out" note (arriving via Sign out). */
  signedOutNote?: boolean;
  onSignIn: (email: string) => void;
  onSSO: (provider: SsoProvider) => void;
  onCreateAccount: () => void;
}

const BTN_PRIMARY =
  "mt-1 w-full rounded-[8px] bg-accent-gradient px-[22px] py-2.5 text-[14.5px] font-semibold text-on-accent transition-[filter] hover:brightness-110";
const SSO_BTN =
  "flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-[8px] border border-border-strong bg-raised py-2 transition-colors hover:border-accent";

function SsoRow({ onSSO }: Readonly<Pick<SignInTemplateProps, "onSSO">>) {
  return (
    <>
      <div className="my-4 flex items-center gap-3 text-xs text-text-subtle">
        <span className="h-px flex-1 bg-border" />
        or continue with
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="flex gap-2">
        <button type="button" className={SSO_BTN} onClick={() => onSSO("Google")}>
          <span className="text-[15px] font-bold" style={{ color: "#4285F4" }}>
            G
          </span>
          <span className="text-[12.5px] font-semibold text-text-muted">Google</span>
        </button>
        <button type="button" className={SSO_BTN} onClick={() => onSSO("Microsoft")}>
          <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden>
            <rect x="1" y="1" width="10" height="10" fill="#F25022" />
            <rect x="13" y="1" width="10" height="10" fill="#7FBA00" />
            <rect x="1" y="13" width="10" height="10" fill="#00A4EF" />
            <rect x="13" y="13" width="10" height="10" fill="#FFB900" />
          </svg>
          <span className="text-[12.5px] font-semibold text-text-muted">Microsoft</span>
        </button>
        <button
          type="button"
          className={SSO_BTN}
          title="Okta — enterprise SAML SSO"
          onClick={() => onSSO("Okta")}
        >
          <span
            aria-hidden
            className="inline-block h-3.5 w-3.5 rounded-full border-[3.5px]"
            style={{ borderColor: "#007DC1" }}
          />
          <span className="text-[12.5px] font-semibold text-text-muted">Okta</span>
        </button>
      </div>
    </>
  );
}

function SignInForm({
  defaultEmail = "",
  signedOutNote = false,
  onSignIn,
  onSSO,
  onCreateAccount,
}: Readonly<SignInTemplateProps>) {
  const { toast } = useToast();
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();

  const submit = () => {
    let ok = true;
    if (!emailLooksValid(email)) {
      setEmailError(
        email.trim() === ""
          ? "Enter your work email."
          : "That doesn’t look like an email address.",
      );
      ok = false;
    }
    if (password === "") {
      setPasswordError("Enter your password.");
      ok = false;
    }
    if (!ok) return;
    if (password === "wrong") {
      /* The standing auth-error demo — type "wrong" to see the failure path. */
      setPasswordError("That password doesn’t match this account.");
      toast(
        "error",
        "Sign-in failed — check your password, or reset it from your identity provider.",
      );
      return;
    }
    onSignIn(email.trim());
  };

  return (
    <>
      <h2 className="mt-[18px] mb-1 text-center text-[22px] font-bold tracking-[-0.01em]">
        Sign in to Weave
      </h2>
      <p className="mb-4 text-center text-[13.5px] leading-[1.6] text-text-muted">
        The Bellbird Coffee workspace is right where you left it.
      </p>
      {signedOutNote && (
        <p
          role="status"
          className="mb-4 rounded-md border border-border bg-raised px-3 py-2 text-[12.5px] text-text-muted"
        >
          You&rsquo;re signed out — your session has ended.
        </p>
      )}
      <TextInput
        label="Work email"
        type="email"
        autoComplete="username"
        value={email}
        error={emailError}
        onChange={(e) => {
          setEmail(e.target.value);
          setEmailError(undefined);
        }}
      />
      <TextInput
        label="Password"
        type="password"
        autoComplete="current-password"
        placeholder="••••••••••••"
        className="mt-3"
        value={password}
        error={passwordError}
        helperText="Demo — any password signs in; type “wrong” to see the error path."
        onChange={(e) => {
          setPassword(e.target.value);
          setPasswordError(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
        }}
      />
      <button type="button" className={`${BTN_PRIMARY} mt-4`} onClick={submit}>
        Sign in
      </button>
      <SsoRow onSSO={onSSO} />
      <p className="mt-5 text-center text-[13px] text-text-muted">
        New to Weave?{" "}
        <button
          type="button"
          className="cursor-pointer font-semibold text-accent hover:underline"
          onClick={onCreateAccount}
        >
          Create an account
        </button>
      </p>
    </>
  );
}

export function SignInTemplate(props: Readonly<SignInTemplateProps>) {
  return (
    <AuthScreen>
      <SignInForm {...props} />
    </AuthScreen>
  );
}
