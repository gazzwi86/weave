"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Sign-up route. Mock only: a valid submit routes to the check-your-email
 * state carrying the address — nothing is stored.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useRouter } from "next/navigation";

import { SignUpTemplate } from "@ui/templates/auth/SignUpTemplate";

export default function SignUpRoute() {
  const router = useRouter();
  return (
    <SignUpTemplate
      onSubmit={(email) => {
        router.push(`/check-email?email=${encodeURIComponent(email)}`);
      }}
      onSignIn={() => {
        router.push("/sign-in");
      }}
    />
  );
}
