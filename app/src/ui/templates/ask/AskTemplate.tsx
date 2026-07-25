"use client";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { KChip } from "@ui/atoms/KChip";
import { StatusDot } from "@ui/atoms/StatusDot";
import { TextArea } from "@ui/atoms/TextArea";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { Tooltip } from "@ui/atoms/Tooltip";

import type { AskExample } from "./askExamples";

/**
 * AskTemplate — the mock's `#sub-query`: NL question pill + example chips,
 * the editable generated-SPARQL pane and a shape-aware result pane
 * (SELECT → table + mini bars, ASK → boolean stat, DESCRIBE → mini-graph
 * placeholder card with "Open in Explore", timeout → error card). Pure
 * presentation — the container derives SELECT/DESCRIBE data from the
 * explore-graph slice; question/SPARQL text comes from `askExamples.ts`.
 */
export interface AskSelectRow {
  key: string;
  target: string;
  kindLabel: string;
  kindColor: string;
  /** Mono connector IRI, e.g. `bellbird:serving`. */
  rel: string;
}

export type AskResult =
  | {
      shape: "select";
      summary: string;
      rows: readonly AskSelectRow[];
      bars: readonly { label: string; count: number }[];
      meta: string;
    }
  | {
      shape: "ask";
      answer: string;
      body: string;
      canvasLabel: string;
      canvasNodeId: string;
      meta: string;
    }
  | {
      shape: "describe";
      focusId: string;
      focusName: string;
      neighbors: readonly { id: string; name: string; kindColor: string }[];
      meta: string;
    }
  | { shape: "timeout" };

export interface AskTemplateProps {
  question: string;
  onQuestionChange: (value: string) => void;
  sparql: string;
  onSparqlChange: (value: string) => void;
  examples: readonly AskExample[];
  activeExampleId: string;
  onPickExample: (id: string) => void;
  onRun: () => void;
  result: AskResult;
  onOpenInExplore: (nodeId: string) => void;
  /** Timeout card's Retry — the mock re-runs the SELECT example. */
  onRetry: () => void;
}

const SELECT_COLUMNS: readonly DataTableColumn<AskSelectRow>[] = [
  { id: "target", header: "?target", render: (row) => <b>{row.target}</b> },
  {
    id: "type",
    header: "Type",
    width: "110px",
    render: (row) => (
      <span className="font-medium" style={{ color: row.kindColor }}>
        {row.kindLabel}
      </span>
    ),
  },
  {
    id: "rel",
    header: "?rel",
    width: "130px",
    render: (row) => <span className="font-mono text-xs text-text-muted">{row.rel}</span>,
  },
];

function SelectResult({ result }: Readonly<{ result: AskResult & { shape: "select" } }>) {
  const max = Math.max(1, ...result.bars.map((bar) => bar.count));
  return (
    <>
      <p className="m-0 mb-2.5 text-md text-text">
        <b className="text-accent">{result.rows.length} bindings</b> — {result.summary}
      </p>
      <DataTable
        label="SELECT bindings"
        columns={SELECT_COLUMNS}
        rows={result.rows}
        rowKey={(row) => row.key}
      />
      <div className="mt-3 flex flex-col gap-1.5">
        {result.bars.map((bar) => (
          <div key={bar.label} className="flex items-center gap-2 text-sm">
            <span className="w-[90px] shrink-0 text-text-subtle">{bar.label}</span>
            <span
              aria-hidden
              className="h-2 rounded-sm bg-accent/60"
              style={{ width: (bar.count / max) * 140 }}
            />
            <span className="font-mono text-xs text-text-muted">{bar.count}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function AskBooleanResult({
  result,
  onOpenInExplore,
}: Readonly<{
  result: AskResult & { shape: "ask" };
  onOpenInExplore: (nodeId: string) => void;
}>) {
  return (
    <div className="text-center py-3">
      <div className="text-[34px] font-bold leading-none text-success">
        {result.answer}
      </div>
      <p className="m-0 mt-2.5 text-md leading-relaxed text-text-muted">{result.body}</p>
      <Button
        variant="ghost"
        size="sm"
        className="mt-3"
        onClick={() => {
          onOpenInExplore(result.canvasNodeId);
        }}
      >
        {result.canvasLabel}
      </Button>
    </div>
  );
}

function DescribeResult({
  result,
  onOpenInExplore,
}: Readonly<{
  result: AskResult & { shape: "describe" };
  onOpenInExplore: (nodeId: string) => void;
}>) {
  return (
    <>
      <p className="m-0 mb-2.5 text-md text-text">
        Neighborhood of <b>{result.focusName}</b> — mini-graph placeholder; the full
        canvas view lives in Explore.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {result.neighbors.map((n) => (
          <span
            key={n.id}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-raised px-2.5 py-1 text-sm text-text-muted"
          >
            <StatusDot color={n.kindColor} size={7} />
            {n.name}
          </span>
        ))}
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="mt-3"
        onClick={() => {
          onOpenInExplore(result.focusId);
        }}
      >
        <Icon name="graph" size={12} />
        Open in Explore
      </Button>
    </>
  );
}

function TimeoutResult({ onRetry }: Readonly<{ onRetry: () => void }>) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-danger/40 bg-danger/10 p-3.5"
    >
      <span className="text-danger mt-0.5" aria-hidden>
        <Icon name="x" size={15} />
      </span>
      <div className="flex-1 text-md leading-relaxed text-text-muted">
        <b className="block text-text">Query timed out after 10 s</b>
        The store may be busy. Your query is unchanged — try again, or narrow it with a
        LIMIT.
      </div>
      <Button variant="ghost" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

function ResultPane(
  props: Readonly<Pick<AskTemplateProps, "result" | "onOpenInExplore" | "onRetry">>,
) {
  const { result } = props;
  if (result.shape === "timeout") return <TimeoutResult onRetry={props.onRetry} />;
  const meta = result.meta;
  return (
    <SideCard title="Result" icon="sparkles" className="mb-0" actions={<span className="text-sm text-text-subtle">{meta}</span>}>
      {result.shape === "select" && <SelectResult result={result} />}
      {result.shape === "ask" && (
        <AskBooleanResult result={result} onOpenInExplore={props.onOpenInExplore} />
      )}
      {result.shape === "describe" && (
        <DescribeResult result={result} onOpenInExplore={props.onOpenInExplore} />
      )}
    </SideCard>
  );
}

export function AskTemplate({
  question,
  onQuestionChange,
  sparql,
  onSparqlChange,
  examples,
  activeExampleId,
  onPickExample,
  onRun,
  result,
  onOpenInExplore,
  onRetry,
}: Readonly<AskTemplateProps>) {
  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="max-w-[1100px] mx-auto px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Ask"
          tooltip={
            <Tooltip title="Ask in plain language">
              Weave translates your question into a formal graph query, runs it against
              the published model, and answers only from what is actually there —
              showing its working. If the model doesn’t contain the answer, it says so
              instead of guessing.
            </Tooltip>
          }
          sub="Ask in plain language — Weave generates SPARQL you can edit, and renders the result to fit its shape: table, boolean or graph."
        />
        <div className="flex items-center gap-2.5 rounded-full border border-border bg-surface px-4 py-2">
          <span className="text-accent" aria-hidden>
            <Icon name="sparkles" size={16} />
          </span>
          <input
            value={question}
            onChange={(event) => {
              onQuestionChange(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") onRun();
            }}
            aria-label="Ask a question"
            className="flex-1 bg-transparent border-0 outline-none text-md text-text placeholder:text-text-subtle"
          />
          <Button variant="gradient" size="sm" onClick={onRun}>
            Ask
          </Button>
        </div>
        <div className="mt-2.5 mb-4 flex items-center gap-1.5 flex-wrap">
          <span className="text-sm text-text-subtle">Examples:</span>
          {examples.map((example) => (
            <KChip
              key={example.id}
              label={example.chipLabel}
              dotColor={example.dotColor}
              active={example.id === activeExampleId}
              onClick={() => {
                onPickExample(example.id);
              }}
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <SideCard
            title="Generated SPARQL — edit and re-run"
            className="mb-0"
            actions={
              <Button variant="ghost" size="sm" onClick={onRun}>
                Run
              </Button>
            }
          >
            <div className="[&_textarea]:font-mono [&_textarea]:text-sm [&_textarea]:leading-relaxed">
              <TextArea
                label="SPARQL query"
                value={sparql}
                onChange={(event) => {
                  onSparqlChange(event.target.value);
                }}
                spellCheck={false}
                rows={11}
              />
            </div>
          </SideCard>
          <ResultPane result={result} onOpenInExplore={onOpenInExplore} onRetry={onRetry} />
        </div>
        <h6 className="mt-6 mb-2 text-xs font-semibold uppercase tracking-[.06em] text-text-subtle">
          Saved queries
        </h6>
        <div className="flex gap-2 flex-wrap">
          {examples
            .filter((example) => example.id !== "timeout")
            .map((example) => (
              <Button
                key={example.id}
                variant="ghost"
                size="sm"
                onClick={() => {
                  onPickExample(example.id);
                }}
              >
                <Icon name={example.savedIcon} size={13} />
                {example.savedLabel}
              </Button>
            ))}
        </div>
      </div>
    </main>
  );
}
