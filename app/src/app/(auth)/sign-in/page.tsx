"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Sign-in route. Calls Better Auth: a real session cookie on success, the
 * server's own message on failure. Arriving with ?signed-out=1 (the shell's
 * sign-out target) shows the session-ended note.
 * useSearchParams needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { SignInTemplate, type SsoProvider } from "@ui/templates/auth/SignInTemplate";

import { authClient, authErrorMessage } from "@/lib/auth/client";

/*
 * Button label → Better Auth provider id. Okta maps to nothing: §7 puts SAML on
 * the enterprise-pilot roadmap and no Okta provider is configured server-side, so
 * the button says so rather than dead-ending at an IdP nobody registered.
 */
const PROVIDER_IDS: Record<SsoProvider, "google" | "microsoft" | undefined> = {
  Google: "google",
  Microsoft: "microsoft",
  Okta: undefined,
};

function SignInContainer() {
  const router = useRouter();
  const params = useSearchParams();
  const signedOut = params.get("signed-out") !== null;
  // `next` — where an invite link (or anything else) sends a signed-out
  // visitor back to once they're in. Falls back to /overview, same as before.
  const next = params.get("next");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  const signIn = (email: string, password: string) => {
    setError(undefined);
    setPending(true);
    void authClient.signIn.email({ email, password }).then((result) => {
      setPending(false);
      if (result.error !== null) {
        setError(authErrorMessage(result.error, "Sign-in failed. Try again."));
        return;
      }
      // refresh() before push: the session cookie only arrived on this response,
      // and the router cache still holds the signed-out render of /overview.
      router.refresh();
      router.push(next ?? "/overview");
    });
  };

  const signInWithProvider = (provider: SsoProvider) => {
    const providerId = PROVIDER_IDS[provider];
    if (providerId === undefined) {
      setError(`${provider} SSO isn’t configured for this deployment.`);
      return;
    }
    setError(undefined);
    // No push: a social sign-in leaves for the IdP and returns to callbackURL.
    // A provider with no credentials errors before any redirect happens.
    void authClient.signIn
      .social({ provider: providerId, callbackURL: "/overview" })
      .then((result) => {
        if (result.error !== null)
          setError(
            authErrorMessage(
              result.error,
              `${provider} sign-in isn’t available on this deployment.`,
            ),
          );
      });
  };

  return (
    <SignInTemplate
      signedOutNote={signedOut}
      error={error}
      pending={pending}
      onSignIn={signIn}
      onSSO={signInWithProvider}
      onCreateAccount={() => {
        router.push(
          next === null ? "/sign-up" : `/sign-up?next=${encodeURIComponent(next)}`,
        );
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
