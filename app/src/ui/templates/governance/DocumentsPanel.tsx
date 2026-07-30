"use client";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Pill } from "@ui/atoms/Pill";
import { Toggle } from "@ui/atoms/Toggle";
import { cx } from "@ui/atoms/cx";

import type { Statement } from "@/lib/schemas/governance";

import { docStats, type GovDocument } from "./governanceDerive";

/**
 * DocumentsPanel — the Governance Documents tab: one card per source
 * document, its counts DERIVED from the statements list, the named-policy-
 * graph toggle (`sh:deactivated`), and the view-document / reconcile /
 * view-statements actions. Documents are typed wiki pages (W2) — the viewer
 * drawer renders the page itself.
 */
export interface DocumentsPanelProps {
  documents: readonly GovDocument[];
  statements: readonly Statement[];
  /** Named-graph active state per document name. */
  activeGraphs: Readonly<Partial<Record<string, boolean>>>;
  onToggleGraph: (docName: string) => void;
  onViewDocument: (docName: string) => void;
  onReconcile: (docName: string) => void;
  onViewStatements: (docName: string) => void;
}

export function DocumentsPanel({
  documents,
  statements,
  activeGraphs,
  onToggleGraph,
  onViewDocument,
  onReconcile,
  onViewStatements,
}: Readonly<DocumentsPanelProps>) {
  return (
    <div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {documents.map((doc) => {
          const stats = docStats(doc.name, statements);
          const active = activeGraphs[doc.name] ?? true;
          return (
            <div
              key={doc.name}
              className={cx(
                "rounded-lg border border-border bg-surface px-4 py-3.5 transition-opacity duration-150",
                !active && "opacity-50",
              )}
            >
              <div className="mb-2 flex items-center gap-2">
                <span
                  aria-hidden
                  className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[7px] bg-kind-policy/20 text-kind-policy"
                >
                  <Icon name="scroll" size={12} strokeWidth={2} />
                </span>
                <b className="text-[14.5px] font-semibold text-text">{doc.name}</b>
                <Pill>{doc.category}</Pill>
                <span
                  className="ml-auto inline-flex items-center gap-1.5"
                  title="Named policy graph — switched off, its statements and compiled shapes stop applying (sh:deactivated)"
                >
                  <span className="font-mono text-2xs text-text-subtle">
                    named graph · {active ? "active" : "off"}
                  </span>
                  <Toggle
                    checked={active}
                    aria-label={`${doc.name} policy graph`}
                    onChange={() => {
                      onToggleGraph(doc.name);
                    }}
                  />
                </span>
              </div>
              <div className="mb-2.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-muted">
                <span>
                  <b className="font-semibold text-text">{stats.statements}</b> statement
                  {stats.statements === 1 ? "" : "s"} extracted
                </span>
                <span>
                  <b className="font-semibold text-text">{stats.compiled}</b> compiled to
                  SHACL
                </span>
                <span>
                  <b className="font-semibold text-text">{stats.recorded}</b> annotation
                  only
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    onViewDocument(doc.name);
                  }}
                >
                  <Icon name="scroll" size={12} />
                  View document
                </Button>
                <Button
                  onClick={() => {
                    onReconcile(doc.name);
                  }}
                >
                  <Icon name="sparkles" size={12} />
                  Reconcile with AI
                </Button>
                <Button
                  onClick={() => {
                    onViewStatements(doc.name);
                  }}
                >
                  View statements
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mb-0 mt-2.5 text-xs text-text-subtle">
        Each document is a named policy graph. Switch one off and its statements — and any
        shapes compiled from them — stop applying (
        <span className="font-mono text-2xs">sh:deactivated</span>).
      </p>
    </div>
  );
}
