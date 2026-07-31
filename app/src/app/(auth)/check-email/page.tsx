"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Check-your-email route. Sign-up already left a real session behind
 * (`requireEmailVerification` is off — see @/lib/auth), so the "Open the link"
 * button is just "continue to the workspace"; the mail carries the verification
 * link, and clicking it is not a precondition for getting in.
 * useSearchParams needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { CheckEmailTemplate } from "@ui/templates/auth/CheckEmailTemplate";

function CheckEmailContainer() {
  const router = useRouter();
  const params = useSearchParams();
  const email = params.get("email") ?? "your work email";
  const next = params.get("next");

  return (
    <CheckEmailTemplate
      email={email}
      onComplete={() => {
        router.push(next ?? "/overview");
      }}
      onWrongAddress={() => {
        router.push("/sign-up");
      }}
    />
  );
}

export default function CheckEmailRoute() {
  return (
    <Suspense>
      <CheckEmailContainer />
    </Suspense>
  );
}
