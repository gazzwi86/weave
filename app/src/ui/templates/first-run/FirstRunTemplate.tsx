"use client";

import type { JSX } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon, type IconName } from "@ui/atoms/Icon";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { ConnectKeyNotice } from "@ui/molecules/connect-key/ConnectKeyNotice";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";

export { aiConfigured } from "@ui/molecules/connect-key/ConnectKeyNotice";

/**
 * FirstRunTemplate — what a brand new workspace sees instead of a wall of zeroes.
 *
 * Council review item 22: no story or fixture existed for a zero-entity
 * workspace, so the genuine first-run experience had never been looked at — and
 * item 14 is the reason it matters. Every dashboard in the product measures the
 * model against itself (coverage gaps, unowned components, SHACL findings), so on
 * an empty graph they all read as alarming zeroes about a workspace whose only
 * problem is that nobody has put anything in it yet. This screen says that out
 * loud and gives the three ways in.
 */
export interface FirstRunStep {
  id: string;
  icon: IconName;
  title: string;
  body: string;
  action: string;
  onAction: () => void;
  /**
   * Why this step's action may not run — role or the no-key precondition
   * (`withKeyGate`, permissions.ts); undefined = it may. `PermissionNote`
   * renders it, `gated()` wires the button to it, the same mechanism every
   * other gated control in the product uses. Not every step needs one: a step
   * that does real non-AI work (Import's upload persists a document even when
   * extraction can't run yet) stays live and reports what it skipped instead.
   */
  gateReason?: string;
}

export interface FirstRunTemplateProps {
  workspaceName: string;
  steps: readonly FirstRunStep[];
  /** No model key connected — the two AI routes in are paused (.SPEC.md §7). */
  aiDisabled?: boolean;
  onConnectKey?: () => void;
}

function StepCard({
  step,
  index,
}: Readonly<{ step: FirstRunStep; index: number }>): JSX.Element {
  const noteId = `first-run-gate-${step.id}`;
  return (
    <li className="flex gap-3 rounded-lg border border-border bg-surface p-4">
      <span
        aria-hidden
        className="flex h-8 w-8 flex-none items-center justify-center rounded-[10px] bg-accent-soft text-accent"
      >
        <Icon name={step.icon} size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="m-0 text-md font-semibold text-text">
          <span className="mr-1.5 font-mono text-sm text-text-subtle">{index + 1}.</span>
          {step.title}
        </h3>
        <p className="m-0 mt-1 text-sm leading-relaxed text-text-muted">{step.body}</p>
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          {...gated(step.gateReason, noteId)}
          onClick={step.onAction}
        >
          {step.action}
        </Button>
        <PermissionNote id={noteId} reason={step.gateReason} className="mt-1.5 block" />
      </div>
    </li>
  );
}

export function FirstRunTemplate({
  workspaceName,
  steps,
  aiDisabled = false,
  onConnectKey,
}: Readonly<FirstRunTemplateProps>) {
  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-[860px] px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title={`${workspaceName} has no model yet`}
          sub="Nothing is broken — there is simply nothing in the graph to describe, check or query. Put the first few things in and every other screen starts to mean something."
        />
        {aiDisabled && (
          <ConnectKeyNotice
            className="mb-4"
            surface="read your documents and interview your experts"
            onConnectKey={onConnectKey}
          />
        )}
        <h2 className="mt-0 mb-2 text-xs font-semibold tracking-[.06em] text-text-subtle uppercase">
          Three ways in
        </h2>
        <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0">
          {steps.map((step, index) => (
            <StepCard key={step.id} step={step} index={index} />
          ))}
        </ul>
        <SideCard title="Why every number reads zero" icon="shield" className="mt-5 mb-0">
          <p className="m-0 text-md leading-relaxed text-text-muted">
            Coverage, rule violations and unowned-component counts all measure the model
            against itself. On an empty graph they are all zero, and that is the honest
            answer — an empty model has nothing to be wrong about. Once real entities
            land, those dashboards start reporting real gaps, and a gap in the record is
            not the same as a gap in the business: absence of record is not absence of
            fact, and every finding is a prompt to check, not a verdict.
          </p>
        </SideCard>
      </div>
    </main>
  );
}
