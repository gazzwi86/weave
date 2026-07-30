"use client";

import { useState } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { Pill } from "@ui/atoms/Pill";
import { DataTable } from "@ui/molecules/data-table/DataTable";
import type { DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { ConnectKeyNotice } from "@ui/molecules/connect-key/ConnectKeyNotice";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { InterviewRequest, InterviewsResponse } from "@/lib/schemas/interviews";

import { NewInterviewDrawer } from "./NewInterviewDrawer";
import { ResultsView } from "./ResultsView";
import { SessionView } from "./SessionView";
import { StatusPill } from "./StatusPill";
import { GOALS } from "./interviewsData";
import type { InterviewGoal } from "./interviewsData";

/* Re-exported so route containers can read the connect-key state without
 * importing a molecule directly (app routes may only reach for templates). */
export { aiConfigured } from "@ui/molecules/connect-key/ConnectKeyNotice";

/**
 * InterviewsTemplate — the mock's `#sub-ce-interviews` screen (W5 = C hybrid):
 * the requests DataTable with status pills, the new-interview Drawer
 * (goal → technique auto-suggest + SME multi-select + validation), the live
 * session view and the completed-results view. All records come from the
 * `/api/v1/interviews` slice via props.
 */
export interface InterviewsProposalOption {
  id: string;
  name: string;
}

export interface InterviewsTemplateProps {
  requests: readonly InterviewRequest[];
  session: InterviewsResponse["session"];
  results: InterviewsResponse["results"];
  /** Workspace people who can be interviewed (members slice). */
  smeOptions: readonly string[];
  proposals: readonly InterviewsProposalOption[];
  onOpenWikiDraft?: (title: string) => void;
  /**
   * True when no model key is connected — the AI half of this surface is paused
   * and says so (.SPEC.md §7's connect-key state), the rest keeps working.
   */
  aiDisabled?: boolean;
  onConnectKey?: () => void;
  /** Reasons the signed-in role may not run interviews; `{}` = it may. */
  gates?: Gates;
}

/** Literal id — this template renders once per page, so it cannot collide. */
const INTERVIEW_NOTE = "gate-interview-run";

type View = "list" | "session" | "results";

const COLUMNS: readonly DataTableColumn<InterviewRequest>[] = [
  {
    id: "topic",
    header: "Topic",
    render: (r) => (
      <>
        <b className="font-semibold">{r.topic}</b>{" "}
        <Pill title="The elicitation goal — it picked the technique.">
          {GOALS[r.goal].label}
        </Pill>
      </>
    ),
  },
  {
    id: "technique",
    header: "Technique",
    width: "230px",
    render: (r) => (
      <span className="flex flex-wrap gap-1">
        {r.technique.map((t) => (
          <Pill key={t}>{t}</Pill>
        ))}
      </span>
    ),
  },
  {
    id: "smes",
    header: "SMEs",
    width: "110px",
    render: (r) => (
      <span className="flex gap-1">
        {r.smes.map((s) => (
          <Avatar key={s} name={s} size={22} />
        ))}
      </span>
    ),
  },
  {
    id: "claims",
    header: "Claims",
    width: "100px",
    render: (r) => (
      <span className="font-mono text-sm text-text-subtle">
        {r.claims > 0 ? `${String(r.claims)} extracted` : "—"}
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    width: "110px",
    render: (r) => <StatusPill status={r.status} />,
  },
  {
    id: "when",
    header: "When",
    width: "150px",
    render: (r) => <span className="font-mono text-sm text-text-subtle">{r.when}</span>,
  },
];

export function InterviewsTemplate({
  requests,
  session,
  results,
  smeOptions,
  proposals,
  onOpenWikiDraft,
  aiDisabled = false,
  onConnectKey,
  gates = {},
}: Readonly<InterviewsTemplateProps>) {
  const { toast } = useToast();
  const [view, setView] = useState<View>("list");
  const [extra, setExtra] = useState<readonly InterviewRequest[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const allRequests = [...extra, ...requests];
  const sessionRequest = allRequests.find((r) => r.id === session.interviewId);
  const resultsRequest = allRequests.find((r) => r.id === results.interviewId);

  const open = (r: InterviewRequest) => {
    if (r.status === "in progress" && r.id === session.interviewId) setView("session");
    else if (r.status === "complete" && r.id === results.interviewId) setView("results");
    else if (r.status === "sent")
      toast(
        "info",
        `Waiting on ${r.smes.join(" and ")} — the session appears here once they start.`,
      );
    else toast("info", "Still a draft — send it and the SMEs get notified.");
  };

  const sendRequest = (topic: string, goal: InterviewGoal, smes: readonly string[]) => {
    setExtra((prev) => [
      {
        id: `iv-${String(Date.now())}`,
        topic,
        goal,
        status: "sent",
        smes: [...smes],
        claims: 0,
        technique: [...GOALS[goal].tech],
        when: "sent just now",
      },
      ...prev,
    ]);
    setDrawerOpen(false);
    toast(
      "success",
      `Request sent to ${smes.join(", ")} — they get a notification and the session opens when they start.`,
    );
  };

  const addDelphiRound = () => {
    if (resultsRequest === undefined) return;
    setExtra((prev) => [
      {
        id: "par-delphi",
        topic: `${resultsRequest.topic.split(" — ")[0] ?? resultsRequest.topic} — Delphi round 2`,
        goal: "validation",
        status: "sent",
        smes: resultsRequest.smes,
        claims: 0,
        technique: ["Delphi", "Teach-back"],
        when: "sent just now",
      },
      ...prev,
    ]);
  };

  const renderView = () => {
    if (view === "session" && sessionRequest !== undefined) {
      return (
        <SessionView
          request={sessionRequest}
          transcript={session.transcript}
          onBack={() => {
            setView("list");
          }}
        />
      );
    }
    if (view === "results" && resultsRequest !== undefined) {
      return (
        <ResultsView
          request={resultsRequest}
          results={results}
          proposals={proposals}
          onBack={() => {
            setView("list");
          }}
          onDelphiStarted={addDelphiRound}
          onOpenWikiDraft={onOpenWikiDraft}
        />
      );
    }
    return (
      <>
        <DataTable
          label="Interview requests"
          columns={COLUMNS}
          rows={allRequests}
          rowKey={(r) => r.id}
          onRowClick={open}
          empty={
            <EmptyState icon="msg" title="No interviews yet">
              Ask the people who hold the knowledge — pick a goal and the AI matches the
              elicitation technique.
            </EmptyState>
          }
        />
        <p className="mt-2.5 text-sm text-text-subtle">
          Every session is a <span className="font-mono text-2xs">prov:Activity</span> —
          the interviewer is a software agent acting on behalf of the requester, and each
          extracted claim links back to the utterance that justified it. See Activity →
          History.
        </p>
      </>
    );
  };

  return (
    /*
     * <main>, not <div> — this template had NO landmark at all, which axe reports
     * four ways at once (measured /interviews 2026-07-30): landmark-one-main ×1,
     * region ×2 for the table and the PROV note sitting outside every landmark,
     * and landmark-no-duplicate-banner + landmark-unique because PageHeader's
     * <header> outside any landmark is a second `banner` beside the Topbar's.
     */
    <main className="mx-auto max-w-[1000px] px-8 py-7">
      <PageHeader
        eyebrow="Constitution"
        title="Interviews"
        sub="The AI interviews your experts. Pick the people and the goal — it matches the elicitation technique, runs a ~15-minute chat session, and turns what it hears into staged model changes and wiki drafts. Every claim keeps a link to the words it came from."
        actions={
          <div className="flex max-w-[260px] flex-col items-end gap-1.5">
            <Button
              size="md"
              {...gated(gates.interview, INTERVIEW_NOTE)}
              onClick={() => {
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
      {aiDisabled && (
        <ConnectKeyNotice
          className="mb-4"
          surface="run interviews with your experts"
          onConnectKey={onConnectKey}
        />
      )}
      {renderView()}
      <NewInterviewDrawer
        open={drawerOpen}
        smeOptions={smeOptions}
        onClose={() => {
          setDrawerOpen(false);
        }}
        onSend={sendRequest}
      />
    </main>
  );
}
