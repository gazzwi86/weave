"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Accept-invite route. The link `sendInvitationEmail` (src/lib/auth/index.ts)
 * mails is `/accept-invite?id={invitation.id}` — this page is the other end
 * of it.
 *
 * No session yet → the invite id round-trips through sign-in/sign-up as
 * `?next=`, so the person lands back here already signed in. Has a session →
 * `authClient.organization.acceptInvitation` does the accept; the server
 * (auth.api.acceptInvitation, called underneath) is what actually checks the
 * email match / expiry / single-use — this page just calls it and renders
 * the result.
 * useSearchParams needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import {
  AcceptInviteTemplate,
  type AcceptInviteStatus,
} from "@ui/templates/auth/AcceptInviteTemplate";

import { authClient, authErrorMessage } from "@/lib/auth/client";

type Outcome = "idle" | "error" | "done";

/** Not a nested ternary (sonarjs/no-nested-conditional) — one flat decision. */
function statusFor(
  id: string | null,
  sessionPending: boolean,
  hasSession: boolean,
  outcome: Outcome,
): AcceptInviteStatus {
  if (id === null) return "missing-id";
  if (sessionPending) return "loading";
  if (!hasSession) return "signed-out";
  if (outcome === "idle") return "accepting";
  return outcome;
}

function AcceptInviteContainer() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id");
  const { data: session, isPending: sessionPending } = authClient.useSession();

  // Only the ASYNC OUTCOME lives in state — "missing-id" / "loading" /
  // "signed-out" are derived by `statusFor` below, not stored, so there is
  // nothing to setState synchronously inside the effect
  // (react-hooks/set-state-in-effect): the effect only ever calls setState
  // from inside the `.then`.
  const [outcome, setOutcome] = useState<Outcome>("idle");
  const [error, setError] = useState<string>();
  const started = useRef(false);

  useEffect(() => {
    if (id === null || sessionPending || session === null || started.current) return;
    started.current = true;
    void authClient.organization.acceptInvitation({ invitationId: id }).then((result) => {
      if (result.error !== null) {
        setError(authErrorMessage(result.error, "This invite could not be accepted."));
        setOutcome("error");
        return;
      }
      setOutcome("done");
    });
  }, [id, sessionPending, session]);

  const status = statusFor(id, sessionPending, session !== null, outcome);
  const next = `/accept-invite?id=${encodeURIComponent(id ?? "")}`;

  return (
    <AcceptInviteTemplate
      status={status}
      error={error}
      signInHref={`/sign-in?next=${encodeURIComponent(next)}`}
      signUpHref={`/sign-up?next=${encodeURIComponent(next)}`}
      onContinue={() => {
        router.push("/settings/members");
      }}
    />
  );
}

export default function AcceptInviteRoute() {
  return (
    <Suspense>
      <AcceptInviteContainer />
    </Suspense>
  );
}
