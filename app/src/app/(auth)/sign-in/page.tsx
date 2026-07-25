"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Sign-in route. Mock only — no real auth: a valid submit (or any SSO button)
 * "creates" the session and hands off to /overview. Arriving with
 * ?signed-out=1 (the shell's sign-out target) shows the session-ended note.
 * useSearchParams needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { SignInTemplate } from "@ui/templates/auth/SignInTemplate";

function SignInContainer() {
  const router = useRouter();
  const signedOut = useSearchParams().get("signed-out") !== null;
  const enterApp = () => {
    router.push("/overview");
  };

  return (
    <SignInTemplate
      defaultEmail="gareth@bellbird.coffee"
      signedOutNote={signedOut}
      onSignIn={enterApp}
      onSSO={enterApp}
      onCreateAccount={() => {
        router.push("/sign-up");
      }}
    />
  );
}

export default function SignInRoute() {
  return (
    <Suspense>
      <SignInContainer />
    </Suspense>
  );
}
