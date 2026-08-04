"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Interviews route container: creates a live session (POST sessions), then
 * owns its transcript/claims state — replied to over SSE
 * (POST sessions/{id}/utterances), confirmed/rejected (POST claims/{id}) and
 * closed (POST finish). Members are the SME options for the drawer.
 *
 * `EventSource` cannot POST, so the utterances round-trip is a hand-rolled
 * fetch + ReadableStream reader, not `EventSource` (deviation from the task's
 * "EventSource/SSE" wording — see the final report).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { toolLabel } from "@ui/templates/ask/AskTemplate";
import { InterviewsTemplate } from "@ui/templates/interviews/InterviewsTemplate";
import { withKeyGate } from "@ui/templates/permissions";

import { api, toProblem } from "@/lib/api/client";
import { postSse } from "@/lib/api/sse-client";
import type { AskToolEvent } from "@/lib/schemas/ask";
import type {
  InterviewClaim,
  SessionCreated,
  SessionDetail,
  FinishedSession,
  Technique,
} from "@/lib/schemas/interviews";

type SessionMessage = SessionDetail["transcript"][number];
import type { Member } from "@/lib/schemas/members";

import { useAiKeyMissing, useGates } from "../useGates";

type SetSession = Dispatch<SetStateAction<SessionDetail | undefined>>;

/** The claims route's response shape (src/lib/interviews/engine.ts `ClaimResult`,
 * not re-imported from the engine module — this is the wire contract, kept local
 * so the client never depends on an internal server type). */
interface ClaimActionResult {
  id: string;
  status: InterviewClaim["status"];
  sentence: string;
  note?: string;
}

function mergeClaims(
  prev: SessionDetail | undefined,
  claims: readonly InterviewClaim[],
): SessionDetail | undefined {
  if (prev === undefined) return prev;
  const byId = new Map(prev.claims.map((c) => [c.id, c]));
  for (const c of claims) byId.set(c.id, c);
  return { ...prev, claims: [...byId.values()] };
}

function appendMessage(
  prev: SessionDetail | undefined,
  message: SessionMessage,
): SessionDetail | undefined {
  return prev === undefined
    ? prev
    : { ...prev, transcript: [...prev.transcript, message] };
}

/** One SSE event from `postUtterance` → the session state update it causes. Pulled
 * out of `send` so neither function nests past ESLint's depth-4 ceiling (mirrors
 * import/page.tsx's `applyStatusEvent`). */
function applySseEvent(
  event: string,
  data: unknown,
  setSession: SetSession,
  onError: (message: string) => void,
): void {
  if (event === "claims") {
    setSession((prev) => mergeClaims(prev, data as InterviewClaim[]));
  } else if (event === "reply") {
    setSession((prev) => appendMessage(prev, data as SessionMessage));
  } else if (event === "error") {
    onError((data as { message: string }).message);
  }
}

/** Streams `POST .../utterances` — the reader itself lives in `@/lib/api/sse-client`. */
const postUtterance = (
  sessionId: string,
  text: string,
  onEvent: (event: string, data: unknown) => void,
): Promise<void> =>
  postSse(
    `/api/v1/interviews/sessions/${sessionId}/utterances`,
    { text },
    onEvent,
    "The interviewer didn't reply.",
  );

export default function InterviewsPage() {
  const router = useRouter();
  const roleGates = useGates();
  const [session, setSession] = useState<SessionDetail | undefined>(undefined);
  const [sending, setSending] = useState(false);
  // The reply as it streams in (`kind: "text"` tokens only — reasoning never
  // renders). Reset per turn; `applySseEvent`'s "reply" already appends the
  // persisted turn to the transcript, so this is purely the live view of it
  // being written, not a second copy of the answer.
  const [draftReply, setDraftReply] = useState("");
  // The lookup in flight, as a sentence. Cleared on `result` and at the end of
  // the turn, so it never outlives the work it describes.
  const [toolNote, setToolNote] = useState<string | undefined>(undefined);
  const [pendingClaimIds, setPendingClaimIds] = useState<ReadonlySet<string>>(new Set());
  const [wikiDraft, setWikiDraft] = useState<string | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);

  // .SPEC.md §7 connect-key state: no connected provider → the AI half is paused.
  const keyMissing = useAiKeyMissing();
  const aiDisabled = keyMissing === true;
  // Role reason wins: withKeyGate only fills gates.interview with the key
  // sentence when the role gate above left it open.
  const gates = withKeyGate(roleGates, "interview", keyMissing);

  const membersQuery = useQuery({
    queryKey: ["members"],
    queryFn: () => api<Member[]>("/api/v1/members"),
  });

  const create = useMutation({
    mutationFn: (body: { topic: string; technique: Technique; subject: string }) =>
      api<SessionCreated>("/api/v1/interviews/sessions", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: ({ data }) => {
      setNotice(undefined);
      setWikiDraft(undefined);
      setSession({
        id: data.id,
        topic: data.topic,
        technique: data.technique,
        experimental: data.experimental,
        status: data.status,
        transcript: [data.opening],
        claims: [],
      });
    },
    onError: (error: unknown) => {
      setNotice(toProblem(error).detail ?? "Couldn't start the interview.");
    },
  });

  const send = async (text: string): Promise<void> => {
    if (session === undefined || sending) return;
    setSending(true);
    setDraftReply("");
    setToolNote(undefined);
    setSession((prev) => appendMessage(prev, { who: "sme", text }));
    try {
      await postUtterance(session.id, text, (event, data) => {
        // `token` is new and unknown to `applySseEvent` on purpose (its own
        // doc comment: matches by name, ignores what it doesn't recognise) —
        // the live draft is built here instead, alongside the existing
        // claims/reply/error handling it still owns unchanged.
        if (event === "token") {
          const chunk = data as { kind: "text" | "reasoning"; text: string };
          if (chunk.kind === "text") setDraftReply((prev) => prev + chunk.text);
        } else if (event === "tool") {
          // Same event and same payload /ask streams — one label function, so
          // the two surfaces cannot drift into two vocabularies for one act.
          const tool = data as AskToolEvent;
          setToolNote(tool.phase === "result" ? undefined : toolLabel(tool));
        } else {
          applySseEvent(event, data, setSession, setNotice);
        }
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The interviewer didn't reply.");
    } finally {
      setSending(false);
      setDraftReply("");
      setToolNote(undefined);
    }
  };

  const claimAction = useMutation({
    mutationFn: (vars: { claimId: string; action: "confirm" | "reject" }) =>
      api<ClaimActionResult>(
        `/api/v1/interviews/sessions/${session?.id ?? ""}/claims/${vars.claimId}`,
        { method: "POST", body: JSON.stringify({ action: vars.action }) },
      ),
    onMutate: (vars) => {
      setPendingClaimIds((prev) => new Set(prev).add(vars.claimId));
    },
    onSuccess: ({ data }) => {
      setSession((prev) => updateClaim(prev, data));
    },
    onError: (error: unknown) => {
      setNotice(toProblem(error).detail ?? "Couldn't record that.");
    },
    onSettled: (_data, _error, vars) => {
      setPendingClaimIds((prev) => {
        const next = new Set(prev);
        next.delete(vars.claimId);
        return next;
      });
    },
  });

  const finish = useMutation({
    mutationFn: () =>
      api<FinishedSession>(`/api/v1/interviews/sessions/${session?.id ?? ""}/finish`, {
        method: "POST",
      }),
    onSuccess: ({ data }) => {
      setWikiDraft(data.wikiDraft);
      setSession((prev) =>
        prev === undefined ? prev : { ...prev, status: data.status },
      );
    },
    onError: (error: unknown) => {
      setNotice(toProblem(error).detail ?? "Couldn't finish the session.");
    },
  });

  if (membersQuery.isPending) return <LoadingPane label="Loading interviews" />;
  if (membersQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(membersQuery.error)}
        onRetry={() => void membersQuery.refetch()}
      />
    );

  // SME options = human workspace members who aren't the requester.
  const smeOptions = membersQuery.data.data
    .filter((m) => m.type === "person" && m.you !== true)
    .map((m) => m.name);

  return (
    <InterviewsTemplate
      gates={gates}
      smeOptions={smeOptions}
      session={session}
      creating={create.isPending}
      onStartSession={(topic, technique, subject) => {
        create.mutate({ topic, technique, subject });
      }}
      sending={sending}
      draftReply={draftReply}
      toolNote={toolNote}
      onSend={(text) => {
        void send(text);
      }}
      onClaimAction={(claimId, action) => {
        claimAction.mutate({ claimId, action });
      }}
      pendingClaimIds={pendingClaimIds}
      onFinish={() => {
        finish.mutate();
      }}
      finishing={finish.isPending}
      wikiDraft={wikiDraft}
      onNewSession={() => {
        setSession(undefined);
        setWikiDraft(undefined);
        setNotice(undefined);
      }}
      notice={notice}
      aiDisabled={aiDisabled}
      onConnectKey={() => {
        router.push("/settings/models");
      }}
    />
  );
}

function updateClaim(
  prev: SessionDetail | undefined,
  result: ClaimActionResult,
): SessionDetail | undefined {
  if (prev === undefined) return prev;
  return {
    ...prev,
    claims: prev.claims.map((c) =>
      c.id === result.id
        ? { ...c, status: result.status, sentence: result.sentence, note: result.note }
        : c,
    ),
  };
}
