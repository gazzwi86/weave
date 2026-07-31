"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { cx } from "@ui/atoms/cx";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { Proposal, ProposalsResponse } from "@/lib/schemas/proposals";

import { diffCounts, type TripleDiff } from "./versionsDerive";

/**
 * AdvancedDrawer — the mock's `#adv-drawer` (Q1=C hybrid, git semantics for
 * power users): branch DAG, per-subject triple diff (green/red mono) and the
 * wave-7 "Explain this change" AI buttons rendering canned plain-English
 * readings above the raw triples.
 */
export interface AdvancedDrawerProps {
  open: boolean;
  /** Key into `tripleDiffs` — "draft" or a version id. */
  diffKey: string;
  tripleDiffs: Readonly<Record<string, TripleDiff>>;
  versions: ProposalsResponse["versions"];
  proposals: readonly Proposal[];
  onClose: () => void;
}

/** Branch colors per proposal status (mock DAG: merged/open accent, draft warn). */
const BRANCH_COLOR: Record<Proposal["status"], string> = {
  merged: "var(--color-accent)",
  open: "var(--color-accent)",
  draft: "var(--color-warn)",
};

/**
 * BranchDag — simple derived SVG: main line with version dots (oldest → draft),
 * one arc per proposal branch. Positions computed from the arrays.
 */
function BranchDag({
  versions,
  proposals,
}: Readonly<Pick<AdvancedDrawerProps, "versions" | "proposals">>) {
  const ordered = [...versions].reverse(); // oldest first on the line
  const stops = [...ordered.map((v) => v.id), "draft"];
  const step = 440 / Math.max(stops.length - 1, 1);
  const xOf = (i: number) => 40 + i * step;
  const baseY = 88;
  return (
    <svg
      viewBox="0 0 520 118"
      role="img"
      aria-label={`Branch graph — ${String(stops.length - 1)} published versions plus the draft, ${String(proposals.length)} proposal branches`}
      className="block w-full"
    >
      <path
        d={`M${String(xOf(0))} ${String(baseY)} H${String(xOf(stops.length - 1))}`}
        stroke="var(--color-border-strong)"
        strokeWidth="2"
      />
      {proposals.map((p, i) => {
        const branchY = 40 + i * 16;
        const fromX = xOf(Math.max(stops.length - 2 - i, 0));
        const toX = xOf(stops.length - 1);
        const midX = (fromX + toX) / 2;
        const color = BRANCH_COLOR[p.status];
        return (
          <g key={p.id}>
            <path
              d={`M${String(fromX)} ${String(baseY)} C ${String(fromX + 20)} ${String(baseY)} ${String(fromX + 20)} ${String(branchY)} ${String(midX)} ${String(branchY)} H${String(toX - 20)} C ${String(toX)} ${String(branchY)} ${String(toX)} ${String(baseY)} ${String(toX)} ${String(baseY)}`}
              stroke={color}
              strokeWidth="1.6"
              fill="none"
              strokeDasharray={p.status === "merged" ? undefined : "5 3"}
            />
            <circle cx={midX} cy={branchY} r="4.5" fill={color} />
            <text
              x={midX + 10}
              y={branchY + 3.5}
              fill={color}
              className="font-mono text-[9.5px]"
            >
              {p.id} · {p.status}
            </text>
          </g>
        );
      })}
      {stops.map((id, i) => {
        const isDraft = id === "draft";
        const isCurrent = !isDraft && versions.find((v) => v.id === id)?.current === true;
        let fill = "var(--color-border-strong)";
        if (isDraft) fill = "none";
        else if (isCurrent) fill = "var(--color-success)";
        return (
          <g key={id}>
            <circle
              cx={xOf(i)}
              cy={baseY}
              r="6"
              fill={fill}
              stroke={isDraft ? "var(--color-text-subtle)" : undefined}
              strokeWidth={isDraft ? 1.6 : undefined}
              strokeDasharray={isDraft ? "2 2" : undefined}
            />
            <text
              x={xOf(i)}
              y={baseY + 20}
              textAnchor="middle"
              fill="var(--color-text-subtle)"
              className="font-mono text-[10px]"
            >
              {id}
            </text>
          </g>
        );
      })}
      <text
        x="30"
        y={baseY - 8}
        fill="var(--color-text-subtle)"
        className="font-mono text-[10px]"
      >
        main
      </text>
    </svg>
  );
}

/**
 * Plain-English reading of a subject group, DERIVED from the group itself.
 *
 * `diffExplain.ts` used to hold hand-written paragraphs keyed `v12`–`v14` and by
 * subject IRI, presented as AI output. Deleted 2026-07-31: the release note is now
 * actually displayed on the timeline (`versionsDerive.ts` `versionNote`), so a
 * per-version narrative that could never move when the data did was a second,
 * staler answer to the same question.
 */
export function groupExplain(subject: string, adds: number, dels: number): string {
  const added = `${String(adds)} fact${adds === 1 ? "" : "s"} added`;
  const removed = dels > 0 ? ` and ${String(dels)} removed` : "";
  return `In plain English: ${added}${removed} on ${subject} — the raw triples below are the exact statements.`;
}

/** Plain-English explanation block (`.adv-explain` register). */
function ExplainBlock({ text }: Readonly<{ text: string }>) {
  return (
    <div className="mb-2 flex gap-2 rounded-md border border-accent/40 bg-accent-soft px-3 py-2 text-sm leading-relaxed text-text">
      <span aria-hidden className="mt-px flex-none text-accent">
        <Icon name="sparkles" size={12} />
      </span>
      <span>{text}</span>
    </div>
  );
}

function DiffGroup({
  group,
  explained,
  onExplain,
}: Readonly<{
  group: TripleDiff["groups"][number];
  explained: boolean;
  onExplain: () => void;
}>) {
  const adds = group.triples.filter((t) => t.op === "add").length;
  return (
    <div className="mb-2.5 overflow-hidden rounded-md border border-border-soft bg-surface">
      <div className="flex items-center gap-2 border-b border-border-soft bg-overlay px-2.5 py-1.5">
        <span className="min-w-0 flex-1 truncate font-mono text-xs font-semibold text-text">
          {group.subject}
        </span>
        <span className="hidden flex-none font-mono text-2xs text-text-subtle sm:inline">
          {group.provenance}
        </span>
        <IconButton
          size="sm"
          aria-label={`Explain the change to ${group.subject}`}
          title="Explain this entity’s change in plain English"
          onClick={onExplain}
        >
          <Icon name="sparkles" size={12} />
        </IconButton>
      </div>
      <div className="px-2.5 py-2">
        {explained && (
          <ExplainBlock
            text={groupExplain(group.subject, adds, group.triples.length - adds)}
          />
        )}
        {group.triples.map((t) => (
          <span
            key={`${t.op}:${t.text}`}
            className={cx(
              "block whitespace-pre-wrap break-all rounded-[3px] px-1.5 py-px font-mono text-xs leading-[1.7]",
              t.op === "add" ? "bg-success/10 text-success" : "bg-danger/10 text-danger",
            )}
          >
            {t.op === "add" ? "+" : "−"} {t.text}
          </span>
        ))}
      </div>
    </div>
  );
}

export function AdvancedDrawer({
  open,
  diffKey,
  tripleDiffs,
  versions,
  proposals,
  onClose,
}: Readonly<AdvancedDrawerProps>) {
  const { toast } = useToast();
  const [wholeExplained, setWholeExplained] = useState(false);
  const [explainedGroups, setExplainedGroups] = useState<readonly string[]>([]);
  // Reset the explain state whenever the drawer retargets — adjust-state-
  // during-render pattern (the set-state-in-effect lint forbids the effect).
  const [prevKey, setPrevKey] = useState(diffKey);
  if (prevKey !== diffKey) {
    setPrevKey(diffKey);
    setWholeExplained(false);
    setExplainedGroups([]);
  }

  const diff = tripleDiffs[diffKey] ?? tripleDiffs.draft;
  const { adds, dels } = diffCounts(diff);

  return (
    <Drawer
      open={open}
      title={`Advanced — ${diff.label}`}
      size="lg"
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="git" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Close
          </Button>
          <Button
            size="md"
            onClick={() => {
              toast("success", "Patch exported — RDF Patch format, ordered A/D rows.");
            }}
          >
            Export as RDF Patch
          </Button>
        </>
      }
    >
      <div className="mb-4">
        <span className="mb-1.5 block text-sm font-semibold text-text-muted">
          Branch graph
        </span>
        <div className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
          <BranchDag versions={versions} proposals={proposals} />
        </div>
        <span className="mt-1.5 block text-xs leading-relaxed text-text-subtle">
          Each commit records <span className="font-mono">prov:wasRevisionOf</span> its
          parent, with <span className="font-mono">prov:wasAttributedTo</span> the author.
        </span>
      </div>
      <div className="mb-3">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-text-muted">{diff.label}</span>
          <span className="rounded-sm bg-success/14 px-1.5 py-px font-mono text-2xs font-bold text-success">
            +{adds}
          </span>
          <span className="rounded-sm bg-danger/14 px-1.5 py-px font-mono text-2xs font-bold text-danger">
            −{dels}
          </span>
          <Button
            className="ml-auto"
            title="AI reads the whole diff and says what actually changed, in plain English"
            onClick={() => {
              setWholeExplained(true);
            }}
          >
            <Icon name="sparkles" size={11} />
            Explain this change
          </Button>
        </div>
        {wholeExplained && (
          <ExplainBlock
            text={`In plain English: ${String(adds)} facts added and ${String(dels)} removed across ${String(diff.groups.length)} entities — the raw triples below are the exact statements.`}
          />
        )}
        {diff.groups.map((group) => (
          <DiffGroup
            key={group.subject}
            group={group}
            explained={explainedGroups.includes(group.subject)}
            onExplain={() => {
              setExplainedGroups((cur) =>
                cur.includes(group.subject) ? cur : [...cur, group.subject],
              );
            }}
          />
        ))}
      </div>
      <p className="m-0 text-sm leading-relaxed text-text-subtle">
        RDF makes diff exact: a version diff is precisely the set of added and removed
        triples — no line-diff ambiguity. Grouped here per subject entity.
      </p>
    </Drawer>
  );
}
