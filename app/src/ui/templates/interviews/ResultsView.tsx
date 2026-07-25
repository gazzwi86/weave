"use client";

import { useRef, useState } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { Pill } from "@ui/atoms/Pill";
import { ChatBubble } from "@ui/molecules/chat/ChatBubble";
import { ClaimCard } from "@ui/molecules/claim-card/ClaimCard";
import { ConflictCard } from "@ui/molecules/claim-card/ConflictCard";
import { ChangeTag } from "@ui/molecules/mutation-card/ChangeTag";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type {
  Claim,
  InterviewRequest,
  InterviewsResponse,
} from "@/lib/schemas/interviews";

import { RichText } from "./RichText";
import { StatusPill } from "./StatusPill";

/**
 * ResultsView — a completed interview (mock's `ivRenderResults`): extracted
 * ClaimCards whose "source utterance" jump scroll-highlights the matching
 * transcript bubble (prov:wasQuotedFrom), the two-SME ConflictCard with a
 * Delphi action, wiki-draft rows, and the send-claims-to-proposal footer.
 */
export interface ResultsProposalOption {
  id: string;
  name: string;
}

export interface ResultsViewProps {
  request: InterviewRequest;
  results: InterviewsResponse["results"];
  proposals: readonly ResultsProposalOption[];
  onBack: () => void;
  /** The Delphi round was started — the list gains a follow-up request. */
  onDelphiStarted: () => void;
  onOpenWikiDraft?: (title: string) => void;
}

const SECTION_H =
  "mb-2.5 mt-5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle";

function MutationChip({ claim }: Readonly<{ claim: Claim }>) {
  if (claim.mutation !== undefined) {
    return (
      <>
        <ChangeTag variant={claim.mutation.tag === "MOD" ? "mod" : "add"}>
          {claim.mutation.tag}
        </ChangeTag>
        <span className="text-sm text-text-muted">{claim.mutation.label}</span>
      </>
    );
  }
  if (claim.wikiDraft !== undefined) {
    return (
      <>
        <ChangeTag variant="page">PAGE</ChangeTag>
        <span className="text-sm text-text-muted">wiki draft — {claim.wikiDraft}</span>
      </>
    );
  }
  return null;
}

export function ResultsView({
  request,
  results,
  proposals,
  onBack,
  onDelphiStarted,
  onOpenWikiDraft,
}: Readonly<ResultsViewProps>) {
  const { toast } = useToast();
  const [flashId, setFlashId] = useState<string | null>(null);
  const [delphiDone, setDelphiDone] = useState(false);
  const [sent, setSent] = useState(false);
  const [proposalId, setProposalId] = useState(proposals[0]?.id ?? "");
  const bubbleRefs = useRef(new Map<string, HTMLDivElement>());

  const showUtterance = (id: string) => {
    bubbleRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlashId(id);
  };

  const { claims, conflict, transcript } = results;
  const modelChanges = claims.filter((c) => c.mutation !== undefined).length;
  const wikiDrafts = claims.filter((c) => c.wikiDraft !== undefined);
  const speakers = [
    ...new Set(transcript.filter((u) => u.who !== "ai").map((u) => u.who)),
  ];

  const startDelphi = () => {
    setDelphiDone(true);
    onDelphiStarted();
    toast(
      "success",
      "Delphi round 2 sent — each SME sees the anonymised group view and their own delta. The two claims stay staged until it converges.",
    );
  };

  const sendClaims = () => {
    const name = proposals.find((p) => p.id === proposalId)?.name ?? "the proposal";
    setSent(true);
    toast(
      "success",
      `${String(claims.length)} claims added to “${name}” — ${String(modelChanges)} model changes + ${String(wikiDrafts.length)} PAGE draft, provenance attached.`,
    );
  };

  return (
    <div>
      <Button className="mb-3" onClick={onBack}>
        ← All interviews
      </Button>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {request.smes.map((s) => (
          <Avatar key={s} name={s} size={22} />
        ))}
        <b className="text-[15px]">{request.topic}</b>
        <StatusPill status={request.status} />
        {request.technique.map((t) => (
          <Pill key={t}>{t}</Pill>
        ))}
        <Pill>
          {speakers.length} sessions · {request.claims} claims
        </Pill>
      </div>
      <h6 className={cx(SECTION_H, "mt-0")}>
        Extracted claims — each links to the words it came from
      </h6>
      <div className="flex flex-col gap-2">
        {claims.map((claim) => (
          <ClaimCard
            key={claim.utterance + claim.text.slice(0, 16)}
            text={claim.text}
            confidence={claim.confidence}
            technique={claim.technique}
            mutation={<MutationChip claim={claim} />}
            onSource={() => {
              showUtterance(claim.utterance);
            }}
          />
        ))}
      </div>
      <ConflictCard
        className="my-3.5"
        question={conflict.question}
        options={[
          {
            who: conflict.options[0].who,
            claim: conflict.options[0].claim,
            onSource: () => {
              showUtterance(conflict.options[0].utterance);
            },
          },
          {
            who: conflict.options[1].who,
            claim: conflict.options[1].claim,
            onSource: () => {
              showUtterance(conflict.options[1].utterance);
            },
          },
        ]}
        note="Both claims stay staged — a Delphi round shows each SME the anonymised group view and their delta."
        action={
          delphiDone ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/45 px-2.5 py-1 text-sm text-success">
              ✓ Delphi round 2 sent to both SMEs
            </span>
          ) : (
            <Button variant="gradient" size="md" onClick={startDelphi}>
              Start a Delphi round
            </Button>
          )
        }
      />
      <h6 className={SECTION_H}>Wiki drafts from the narrative material</h6>
      {wikiDrafts.map((claim) => (
        <div
          key={claim.wikiDraft}
          className="mt-2 flex items-center gap-2.5 rounded-lg border border-border bg-surface px-3.5 py-2.5 text-md"
        >
          <span className="text-text-subtle">
            <Icon name="scroll" size={14} />
          </span>
          <b>{claim.wikiDraft}</b>
          <span className="text-sm text-text-subtle">
            drafted from the session narrative · unconfirmed until saved to a proposal
          </span>
          <Button
            className="ml-auto"
            onClick={() => {
              onOpenWikiDraft?.(claim.wikiDraft ?? "");
            }}
          >
            Open page
          </Button>
        </div>
      ))}
      <div className="my-4 flex flex-wrap items-center gap-2.5">
        <span className="text-md text-text-muted">
          {claims.length} claims ready — {modelChanges} model changes +{" "}
          {wikiDrafts.length} wiki draft. The conflicting pair stays here until Delphi
          resolves it.
        </span>
        <span className="flex-1" />
        {sent ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/45 px-2.5 py-1 text-sm text-success">
            ✓ Sent — on “{proposals.find((p) => p.id === proposalId)?.name}”
          </span>
        ) : (
          <>
            <select
              aria-label="Target proposal"
              value={proposalId}
              onChange={(e) => {
                setProposalId(e.target.value);
              }}
              className="h-8 cursor-pointer rounded-md border border-border-strong bg-raised px-2 font-[inherit] text-md text-text"
            >
              {proposals.map((p) => (
                <option key={p.id} value={p.id}>
                  Proposal: {p.name}
                </option>
              ))}
            </select>
            <Button variant="gradient" size="md" onClick={sendClaims}>
              Send {claims.length} claims to proposal
            </Button>
          </>
        )}
      </div>
      <h6 className={SECTION_H}>Transcript — the provenance behind every claim</h6>
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="border-b border-border-soft px-4 py-2.5 text-sm text-text-subtle">
          {speakers.map((s, i) => `Session ${String(i + 1)} — ${s}`).join(" · then ")}.
          Claims quote utterances verbatim (
          <span className="font-mono text-2xs">prov:wasQuotedFrom</span>).
        </div>
        {/* ponytail: plain scroll region, not ChatThread — its stick-to-newest
            effect would fight the source-utterance scroll-highlight jump. */}
        <div
          role="log"
          aria-label="Interview transcript"
          className="flex max-h-[420px] flex-col gap-2.5 overflow-y-auto p-4"
        >
          {transcript.map((u) => (
            <div
              key={u.id}
              ref={(el) => {
                if (el) bubbleRefs.current.set(u.id, el);
              }}
              className={cx(
                "flex rounded-xl transition-shadow duration-300",
                u.who !== "ai" && "self-start",
                flashId === u.id && "shadow-[0_0_0_2px_var(--color-accent)]",
              )}
            >
              <ChatBubble
                role={u.who === "ai" ? "assistant" : "user"}
                label={`${u.who === "ai" ? "interviewer" : u.who} · ${u.id}`}
                className={u.who !== "ai" ? "rounded-bl-sm rounded-br-xl" : undefined}
              >
                <RichText html={u.text} />
              </ChatBubble>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
