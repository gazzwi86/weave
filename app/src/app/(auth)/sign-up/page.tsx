"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Sign-up route. Creates a real Better Auth account, then routes to the
 * check-your-email state carrying the address.
 *
 * Sign-up leaves the caller signed in: `requireEmailVerification` is off (see
 * @/lib/auth — an install with no SMTP_URL still has to get its first operator
 * in), so Better Auth's auto sign-in issues the session on this response and
 * the verification mail is a follow-up, not a gate.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

import { SignUpTemplate } from "@ui/templates/auth/SignUpTemplate";

import { authClient, authErrorMessage } from "@/lib/auth/client";

export default function SignUpRoute() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  return (
    <SignUpTemplate
      error={error}
      pending={pending}
      onSubmit={({ name, email, password }) => {
        setError(undefined);
        setPending(true);
        void authClient.signUp.email({ name, email, password }).then((result) => {
          setPending(false);
          if (result.error !== null) {
            setError(authErrorMessage(result.error, "Could not create that account."));
            return;
          }
          router.refresh();
          router.push(`/check-email?email=${encodeURIComponent(email)}`);
        });
      }}
      onSignIn={() => {
        router.push("/sign-in");
      }}
    />
  );
}
