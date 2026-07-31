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
 *
 * `next` (e.g. from an invite link, /accept-invite) round-trips through
 * check-email so "Open the link" lands back where the visitor started instead
 * of always the Explore landing.
 * useSearchParams needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { SignUpTemplate } from "@ui/templates/auth/SignUpTemplate";

import { authClient, authErrorMessage } from "@/lib/auth/client";

function SignUpContainer() {
  const router = useRouter();
  const next = useSearchParams().get("next");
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
          const params = new URLSearchParams({ email });
          if (next !== null) params.set("next", next);
          router.push(`/check-email?${params.toString()}`);
        });
      }}
      onSignIn={() => {
        router.push(
          next === null ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`,
        );
      }}
    />
  );
}

export default function SignUpRoute() {
  return (
    <Suspense>
      <SignUpContainer />
    </Suspense>
  );
}
