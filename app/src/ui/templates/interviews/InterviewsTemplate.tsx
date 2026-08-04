"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";
import { ConnectKeyNotice } from "@ui/molecules/connect-key/ConnectKeyNotice";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";

import type { SessionDetail, Technique } from "@/lib/schemas/interviews";

import type { Gates } from "../permissions";
import { NewInterviewDrawer } from "./NewInterviewDrawer";
import { SessionView } from "./SessionView";

/* Re-exported so route containers can read the connect-key state without
 * importing a molecule directly (app routes may only reach for templates). */
export { aiConfigured } from "@ui/molecules/connect-key/ConnectKeyNotice";

/**
 * InterviewsTemplate — creates and runs a live text-chat interview session
 * against the P5 session engine (POST /interviews/sessions**). There is no
 * request list here: the API has no session-collection endpoint (single
 * session by id only), so this surface is create-then-chat, not a table of
 * past requests.
 */
export interface InterviewsTemplateProps {
  smeOptions: readonly string[];
  session?: SessionDetail;
  creating: boolean;
  onStartSession: (topic: string, technique: Technique, subject: string) => void;
  sending: boolean;
  /** The AI's reply streaming in — forwarded to `SessionView`'s `ChatThread`. */
  draftReply?: string;
  /** The graph lookup in flight — forwarded the same way, same reason. */
  toolNote?: string;
  onSend: (text: string) => void;
  onClaimAction: (claimId: string, action: "confirm" | "reject") => void;
  pendingClaimIds?: ReadonlySet<string>;
  onFinish: () => void;
  finishing: boolean;
  wikiDraft?: string | null;
  onNewSession: () => void;
  /** A create/send/claim/finish failure to show inline — cleared on the next
   * successful action. */
  notice?: string;
  /**
   * True when no model key is connected — the AI half of this surface is paused
   * and says so (.SPEC.md §7's connect-key state), the rest keeps working.
   */
  aiDisabled?: boolean;
  onConnectKey?: () => void;
  /** Reasons the signed-in role may not run interviews; `{}` = it may. */
  gates?: Gates;
}

const INTERVIEW_NOTE = "gate-interview-run";

export function InterviewsTemplate({
  smeOptions,
  session,
  creating,
  onStartSession,
  sending,
  draftReply,
  toolNote,
  onSend,
  onClaimAction,
  pendingClaimIds,
  onFinish,
  finishing,
  wikiDraft,
  onNewSession,
  notice,
  aiDisabled = false,
  onConnectKey,
  gates = {},
}: Readonly<InterviewsTemplateProps>) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    /*
     * <main>, not <div> — this template had NO landmark at all, which axe reports
     * four ways at once (measured /interviews 2026-07-30): landmark-one-main ×1,
     * region ×2 for the table and the PROV note sitting outside every landmark,
     * and landmark-no-duplicate-banner + landmark-unique because PageHeader's
     * <header> outside any landmark is a second `banner` beside the Topbar's.
     */
    <main className="mx-auto max-w-[860px] px-8 py-7">
      <PageHeader
        eyebrow="Constitution"
        title="Interviews"
        sub="Chat with an AI interviewer that runs an elicitation technique on your expertise. Claims it draws out stay linked to the words they came from, and nothing joins the model until you confirm it."
        actions={
          <div className="flex max-w-[260px] flex-col items-end gap-1.5">
            <Button
              size="md"
              {...gated(gates.interview, INTERVIEW_NOTE)}
              onClick={() => {
                if (session !== undefined) onNewSession();
                setDrawerOpen(true);
              }}
            >
              <Icon name="msg" size={13} />
              New interview
            </Button>
            <PermissionNote id={INTERVIEW_NOTE} reason={gates.interview} />
          </div>
        }
      />
      {notice !== undefined && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {notice}
        </p>
      )}
      {aiDisabled && (
        <ConnectKeyNotice
          className="mb-4"
          surface="run interviews with your experts"
          onConnectKey={onConnectKey}
        />
      )}
      {session === undefined ? (
        <EmptyState icon="msg" title="No interview running">
          Start one and talk to the AI interviewer directly — it runs the technique, you
          answer, and claims appear here as they&apos;re drawn out.
        </EmptyState>
      ) : (
        <SessionView
          session={session}
          sending={sending}
          draftReply={draftReply}
          toolNote={toolNote}
          onSend={onSend}
          onClaimAction={onClaimAction}
          pendingClaimIds={pendingClaimIds}
          onFinish={onFinish}
          finishing={finishing}
          wikiDraft={wikiDraft}
          onBack={onNewSession}
        />
      )}
      <p className="mt-2.5 text-sm text-text-subtle">
        Every session is a <span className="font-mono text-2xs">prov:Activity</span> — the
        interviewer is a software agent acting on behalf of the requester, and each
        extracted claim links back to the utterance that justified it. See Activity →
        History.
      </p>
      <NewInterviewDrawer
        open={drawerOpen}
        smeOptions={smeOptions}
        onClose={() => {
          setDrawerOpen(false);
        }}
        onSend={(topic, technique, subject) => {
          onStartSession(topic, technique, subject);
          setDrawerOpen(false);
        }}
      />
      {creating && (
        <p role="status" className="mt-2 text-sm text-text-subtle">
          Starting the session…
        </p>
      )}
    </main>
  );
}
