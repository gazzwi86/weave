"use client";

import { Button } from "@ui/atoms/Button";
import { Pill } from "@ui/atoms/Pill";
import { ChatBubble } from "@ui/molecules/chat/ChatBubble";
import { ChatInput } from "@ui/molecules/chat/ChatInput";
import { ChatThread } from "@ui/molecules/chat/ChatThread";
import { DisclosureBanner } from "@ui/molecules/chat/DisclosureBanner";
import { ClaimCard } from "@ui/molecules/claim-card/ClaimCard";

import type { InterviewClaim, SessionDetail } from "@/lib/schemas/interviews";

/**
 * SessionView — the live text-chat session (.SPEC.md §10 "text chat only"):
 * transcript, claim cards at technique checkpoints (confirm/reject), a
 * finish button, and the outcome once the session completes. Pure props —
 * the container owns the SSE connection and every mutation.
 */
export interface SessionViewProps {
  session: SessionDetail;
  /** True while an utterance round-trip (POST + SSE reply) is in flight. */
  sending: boolean;
  /** The AI's reply as it streams in, `kind: "text"` tokens only — reasoning
   * never renders here, same as the persisted turn it will settle into.
   * Empty/undefined shows the typing dots instead. */
  draftReply?: string;
  /** The graph lookup the interviewer is making right now, as a sentence — the
   * probe reads the graph mid-turn and that stretch is otherwise silent. */
  toolNote?: string;
  onSend: (text: string) => void;
  onClaimAction: (claimId: string, action: "confirm" | "reject") => void;
  /** Claim ids with a confirm/reject in flight. */
  pendingClaimIds?: ReadonlySet<string>;
  onFinish: () => void;
  finishing: boolean;
  /** Set once /finish returns. */
  wikiDraft?: string | null;
  onBack: () => void;
}

function ClaimStatusPill({ status }: Readonly<{ status: InterviewClaim["status"] }>) {
  if (status === "confirmed") return <Pill variant="published">Confirmed</Pill>;
  if (status === "rejected") return <Pill variant="unconfirmed">Rejected</Pill>;
  return null;
}

const BAND_VARIANT: Record<
  InterviewClaim["band"],
  "published" | "draft" | "unconfirmed"
> = {
  High: "published",
  Medium: "draft",
  Low: "unconfirmed",
};

/** Confidence band, rendered as the API computed it — never recomputed here. */
function BandPill({ band }: Readonly<{ band: InterviewClaim["band"] }>) {
  return <Pill variant={BAND_VARIANT[band]}>{band} confidence</Pill>;
}

/** aria-disabled spread, pulled out so a gated control never nests a ternary
 * inside another conditional's branch (sonarjs/no-nested-conditional). */
function gatedProps(disabled: boolean): { "aria-disabled"?: true } {
  return disabled ? { "aria-disabled": true } : {};
}

function ClaimList({
  claims,
  onClaimAction,
  pendingClaimIds,
}: Readonly<{
  claims: readonly InterviewClaim[];
  onClaimAction: (claimId: string, action: "confirm" | "reject") => void;
  pendingClaimIds: ReadonlySet<string>;
}>) {
  if (claims.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-border px-4 py-3">
      <div className="text-sm font-medium text-text-muted">Claims to confirm</div>
      {claims.map((claim) => (
        <ClaimCard
          key={claim.id}
          text={claim.sentence}
          confidence={Math.round(claim.confidence * 100)}
          technique={claim.technique}
          onSource={() => {
            // ponytail: no transcript-jump wiring yet (utterance ref only, no
            // scroll target) — add when the thread carries per-bubble anchors.
          }}
          mutation={
            <span className="flex items-center gap-1.5">
              <BandPill band={claim.band} />
              {claim.status === "pending" ? (
                <>
                  <Button
                    size="sm"
                    {...gatedProps(pendingClaimIds.has(claim.id))}
                    onClick={() => {
                      onClaimAction(claim.id, "confirm");
                    }}
                  >
                    Confirm
                  </Button>
                  <Button
                    size="sm"
                    {...gatedProps(pendingClaimIds.has(claim.id))}
                    onClick={() => {
                      onClaimAction(claim.id, "reject");
                    }}
                  >
                    Reject
                  </Button>
                </>
              ) : (
                <ClaimStatusPill status={claim.status} />
              )}
            </span>
          }
        />
      ))}
    </div>
  );
}

export function SessionView({
  session,
  sending,
  draftReply,
  toolNote,
  onSend,
  onClaimAction,
  pendingClaimIds = new Set(),
  onFinish,
  finishing,
  wikiDraft,
  onBack,
}: Readonly<SessionViewProps>) {
  const complete = session.status === "complete";

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <Button size="sm" onClick={onBack}>
          ← Back
        </Button>
        <div className="flex items-center gap-1.5">
          <Pill>{session.technique}</Pill>
          {session.experimental && <Pill variant="unconfirmed">Experimental</Pill>}
        </div>
      </div>
      <div className="px-4 pt-3">
        <DisclosureBanner>
          You are talking to an AI interviewer, not a person. What you say here becomes
          claims a human reviews before anything joins the model.
        </DisclosureBanner>
      </div>
      <ChatThread
        typing={sending}
        draftText={draftReply}
        toolNote={toolNote}
        label={`Interview: ${session.topic}`}
        className="flex-1"
      >
        {session.transcript.map((m, i) => (
          <ChatBubble key={i} role={m.who === "ai" ? "assistant" : "user"} label={m.who}>
            {m.text}
          </ChatBubble>
        ))}
      </ChatThread>
      <ClaimList
        claims={session.claims}
        onClaimAction={onClaimAction}
        pendingClaimIds={pendingClaimIds}
      />
      {complete ? (
        <div className="flex flex-col gap-2 border-t border-border px-4 py-3">
          <div className="text-sm font-medium text-text-muted">Session complete</div>
          {wikiDraft !== null && wikiDraft !== undefined ? (
            <div className="rounded-md border border-border bg-raised p-3 text-sm leading-[1.6] whitespace-pre-wrap text-text-muted">
              {wikiDraft}
            </div>
          ) : (
            <p className="m-0 text-sm text-text-subtle">No wiki draft was produced.</p>
          )}
          <p className="m-0 text-sm text-text-subtle">
            Confirmed claims are staged on this session&apos;s proposal — find it under
            Versions.
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-2 border-t border-border px-3 py-2.5">
          <ChatInput
            onSubmit={onSend}
            disabled={sending}
            placeholder="Say what you know…"
            label="Your answer"
            className="flex-1"
          />
          <Button size="sm" {...gatedProps(finishing)} onClick={onFinish}>
            Finish
          </Button>
        </div>
      )}
    </div>
  );
}
