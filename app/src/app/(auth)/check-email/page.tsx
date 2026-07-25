"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Check-your-email route. The demo "Open the link" button completes the faked
 * session and hands off to /overview (in the real flow it lives in the inbox).
 * useSearchParams needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { CheckEmailTemplate } from "@ui/templates/auth/CheckEmailTemplate";

function CheckEmailContainer() {
  const router = useRouter();
  const email = useSearchParams().get("email") ?? "your work email";

  return (
    <CheckEmailTemplate
      email={email}
      onComplete={() => {
        router.push("/overview");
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
