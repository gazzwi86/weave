"use client";

import { useId, useRef } from "react";

import { Button } from "@ui/atoms/Button";
import { Field, inputClasses } from "@ui/atoms/Field";
import { Icon } from "@ui/atoms/Icon";
import { KChip } from "@ui/atoms/KChip";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { Spinner } from "@ui/atoms/Spinner";
import { Tooltip } from "@ui/atoms/Tooltip";
import { ConnectKeyNotice } from "@ui/molecules/connect-key/ConnectKeyNotice";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";

import type { AskPhaseEvent, AskTokenEvent, AskToolEvent } from "@/lib/schemas/ask";
import type { Problem } from "@/lib/schemas/common";
import type { QueryResponse } from "@/lib/schemas/query";

import type { Gates } from "../permissions";
import { IRI_PREFIXES, MAIN_GRAPH, type AskExample } from "./askExamples";

/* Re-exported so route containers can read the connect-key state without
 * importing a molecule directly (app routes may only reach for templates). */
export { aiConfigured } from "@ui/molecules/connect-key/ConnectKeyNotice";

const ASK_NOTE = "gate-ask";

/**
 * What the container tracks while `/ask` streams, reduced to what the UI needs
 * to render honestly. Built from real `phase`/`token` events only — see
 * `askActivityLabel` below for why no state here is invented.
 */
export interface AskActivity {
  /** Undefined only in the gap between submit and the first `phase` event. */
  phase?: AskPhaseEvent;
  /** The most recent token's kind — tells reasoning-model "thinking" apart
   * from the query actually being written. */
  tokenKind?: AskTokenEvent["kind"];
  /**
   * The most recent `tool` event, if the model has reached into the graph on
   * this attempt. It outranks `tokenKind` in the label for the length of a
   * lookup and no longer: a model waiting on `search` is emitting no tokens at
   * all, so without this the surface says "Thinking…" through twenty seconds of
   * work it could be naming out loud. Cleared on `result`, so the label falls
   * back to whatever the tokens say the moment the lookup lands.
   */
  tool?: AskToolEvent;
  /**
   * The raw `kind: "text"` generation buffered so far, fences/preamble and
   * all — reset on every new `attempt`. This is progress, NOT the query: the
   * server unfences and prefixes it for `result`, so showing it unmodified
   * here is the honest choice — anything "cleaned up" client-side would be a
   * second, possibly wrong, guess at what the server will actually produce.
   */
  preview: string;
  elapsedMs: number;
  /** The model serving the tier this prompt runs on, when known. */
  model?: string;
}

/**
 * The activity label, derived ONLY from the real phase/attempt/token-kind the
 * server already reported — no timer-driven word cycling. A reasoning model
 * spends its first ~15s emitting nothing but `kind: "reasoning"` tokens
 * (278:2 measured live against deepseek-r1:14b), so "Thinking…" during that
 * window is a true statement, not decoration; a model that goes quiet keeps
 * whatever label it last earned while `elapsedMs` keeps counting, which is
 * what tells a stuck model from a slow one, not the label itself.
 */
type TokenKind = AskTokenEvent["kind"] | undefined;

const generatingLabel = (tokenKind: TokenKind, repair: boolean): string => {
  if (tokenKind === "reasoning") return repair ? "Rethinking the fix…" : "Thinking…";
  if (tokenKind === "text") return repair ? "Rewriting the query…" : "Writing the query…";
  return repair ? "Reading what failed…" : "Reading the ontology…";
};

const repairingLabel = (tokenKind: TokenKind): string => {
  if (tokenKind === "reasoning") return "Working out the fix…";
  if (tokenKind === "text") return "Rewriting the query…";
  return "Diagnosing the failure…";
};

/**
 * What a graph lookup is called on screen. The tool NAME is the honest word for
 * it — the user can go read what `search` does — and `detail` is the argument,
 * so "Searching the graph for refund" is a claim we can back with the event that
 * produced it. A tool that errored says so rather than disappearing.
 */
export function toolLabel(tool: AskToolEvent): string {
  const verb: Record<string, string> = {
    search: "Searching the graph",
    get_entity: "Reading an entity",
    neighborhood: "Following its connections",
    glossary_lookup: "Checking the glossary",
  };
  const head = verb[tool.name] ?? `Calling ${tool.name}`;
  if (tool.phase === "error") return `${head} failed…`;
  return tool.detail === undefined ? `${head}…` : `${head} for ${tool.detail}…`;
}

export function askActivityLabel(
  activity: Readonly<Pick<AskActivity, "phase" | "tokenKind" | "tool">>,
): string {
  const { phase, tokenKind, tool } = activity;
  // A lookup in flight is the truest thing we know about what the model is
  // doing, and it is the window where no token arrives to say anything else.
  if (tool !== undefined && tool.phase !== "result") return toolLabel(tool);
  if (phase === undefined) return "Starting…";
  const repair = phase.attempt === 2;
  if (phase.phase === "generating") return generatingLabel(tokenKind, repair);
  if (phase.phase === "running")
    return repair ? "Running the repaired query…" : "Running the query…";
  // phase.phase === "repairing": a fresh generate/run pass, triggered by the
  // first attempt failing to run or inventing vocabulary.
  return repairingLabel(tokenKind);
}

/** The Ask button's own label — "Ask" idle, the live phase word while
 * streaming (falls back to "Asking…" before the first `phase` event). */
function askButtonLabel(asking: boolean, activity: AskActivity | undefined): string {
  if (!asking) return "Ask";
  if (activity === undefined) return "Asking…";
  return askActivityLabel(activity);
}

function formatElapsed(ms: number): string {
  const seconds = ms / 1000;
  return seconds < 10 ? `${seconds.toFixed(1)}s` : `${String(Math.round(seconds))}s`;
}

/**
 * The Result pane's view while `/ask` streams: the animated label above is
 * real-state-driven (see `askActivityLabel`), elapsed time and the answering
 * model are shown so a 90s wait reads as "working", and the raw preview —
 * unfenced text included — is shown AS THE MODEL WROTE IT, not the query.
 */
function AskActivityView({ activity }: Readonly<{ activity: AskActivity }>) {
  const label = askActivityLabel(activity);
  return (
    <div className="py-4">
      <div
        role="status"
        className="flex flex-wrap items-center gap-2.5 text-md text-text-muted"
      >
        <Spinner label={label} />
        <span
          key={label}
          className="animate-[fade-in_.25s_var(--ease-out)] motion-reduce:animate-none"
        >
          {label}
        </span>
        <span className="text-sm text-text-subtle">
          {formatElapsed(activity.elapsedMs)}
          {activity.model !== undefined ? ` · ${activity.model}` : ""}
        </span>
      </div>
      {activity.preview.trim() !== "" && (
        <pre className="mt-3 max-h-[160px] overflow-y-auto rounded-lg border border-border-soft bg-raised p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-text-subtle">
          {activity.preview}
        </pre>
      )}
    </div>
  );
}

/**
 * AskTemplate — the Query surface. Both panes are REAL: `onRun` executes the
 * editor's text via POST /api/v1/query, and `onAskQuestion` translates the
 * plain-language box via POST /api/v1/ask (NL→SPARQL, P5) — the generated query
 * lands in the editor, inspectable, and the result pane renders whatever shape
 * came back (SELECT → table, ASK → boolean, CONSTRUCT / DESCRIBE → triples).
 * `askNote` carries the honest-empty or could-not-run explanation beside it.
 */
export interface AskTemplateProps {
  question: string;
  onQuestionChange: (value: string) => void;
  /** NL submit — generates SPARQL, runs it, and fills the editor with the query. */
  onAskQuestion: () => void;
  /** True while the question is being translated and run. */
  asking: boolean;
  /** Real-event-driven progress while `asking` — undefined until the first
   * `phase` event lands, or when the container isn't asking at all. */
  activity?: AskActivity;
  /** Honest-empty ("no data on X") or could-not-run explanation from /ask. */
  askNote?: string;
  /**
   * True when no model key is connected. SPARQL still runs — .SPEC.md §7 keeps
   * read/explore/query working without a key — so only the plain-language half
   * shows the connect-key state.
   */
  aiDisabled?: boolean;
  onConnectKey?: () => void;
  /** Reasons the ask control may not run — role plus the no-key precondition
   * merged by `withKeyGate` (permissions.ts); `{}` = it may. */
  gates?: Gates;
  sparql: string;
  onSparqlChange: (value: string) => void;
  /** Executes the editor's SPARQL for real. */
  onRun: () => void;
  running: boolean;
  result?: QueryResponse;
  /** RFC 9457 problem from the BFF — a parse error lands here, not as a crash. */
  error?: Problem;
  examples: readonly AskExample[];
  activeExampleId: string;
  onPickExample: (id: string) => void;
  /** Full IRI → canvas entity, so a result cell can pivot into Explore. */
  entityByIri: Readonly<Partial<Record<string, { id: string; name: string }>>>;
  onOpenInExplore: (nodeId: string) => void;
}

/** Fold a long IRI back to its prefixed form so a table cell stays readable. */
export function compactIri(value: string): string {
  for (const [prefix, expansion] of IRI_PREFIXES) {
    if (value.startsWith(expansion)) return prefix + value.slice(expansion.length);
  }
  return value;
}

/**
 * A zero-row result is almost always this mistake, and it is silent: the default
 * graph is empty because a named graph is a branch, so an unscoped query matches
 * nothing rather than erroring.
 */
export function missingGraphScope(sparql: string, result?: QueryResponse): boolean {
  if (result === undefined) return false;
  const empty = (result.rows?.length ?? result.triples?.length ?? 1) === 0;
  return empty && result.boolean !== true && !/\b(?:GRAPH|FROM)\b/i.test(sparql);
}

type BindingRow = Readonly<Record<string, string>> & { readonly __key: string };

function ValueCell({
  value,
  entityByIri,
  onOpenInExplore,
}: Readonly<{
  value: string | undefined;
  entityByIri: AskTemplateProps["entityByIri"];
  onOpenInExplore: (nodeId: string) => void;
}>) {
  if (value === undefined) return <span className="text-text-subtle">—</span>;
  const entity = entityByIri[value];
  if (entity === undefined)
    return <span className="font-mono text-xs break-all">{compactIri(value)}</span>;
  return (
    <button
      type="button"
      title={`Open ${entity.name} on the Explore canvas`}
      onClick={() => {
        onOpenInExplore(entity.id);
      }}
      className="cursor-pointer rounded-md border border-border bg-hover px-2 py-[3px] text-sm text-text hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      {entity.name}
    </button>
  );
}

function BindingsResult({
  result,
  entityByIri,
  onOpenInExplore,
}: Readonly<{
  result: QueryResponse;
  entityByIri: AskTemplateProps["entityByIri"];
  onOpenInExplore: (nodeId: string) => void;
}>) {
  const rows: BindingRow[] = (result.rows ?? []).map((row, index) => ({
    ...row,
    __key: String(index),
  }));
  const columns: DataTableColumn<BindingRow>[] = (result.vars ?? []).map((name) => ({
    id: name,
    header: `?${name}`,
    render: (row) => (
      <ValueCell
        value={row[name]}
        entityByIri={entityByIri}
        onOpenInExplore={onOpenInExplore}
      />
    ),
  }));
  if (rows.length === 0)
    return <EmptyState icon="table">No bindings — the query matched nothing.</EmptyState>;
  return (
    <>
      <p className="m-0 mb-2.5 text-md text-text">
        <b className="text-accent">
          {rows.length} binding{rows.length === 1 ? "" : "s"}
        </b>{" "}
        from the published graph.
      </p>
      <DataTable
        label="SPARQL bindings"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.__key}
      />
    </>
  );
}

function BooleanResult({ value }: Readonly<{ value: boolean }>) {
  return (
    <div className="py-3 text-center">
      <div
        className={`text-[40px] leading-none font-bold ${value ? "text-success" : "text-danger"}`}
      >
        {value ? "Yes" : "No"}
      </div>
      <p className="m-0 mt-2.5 text-md leading-relaxed text-text-muted">
        The store evaluated the ASK pattern against the published graph.
      </p>
    </div>
  );
}

function TriplesResult({
  result,
  entityByIri,
  onOpenInExplore,
}: Readonly<{
  result: QueryResponse;
  entityByIri: AskTemplateProps["entityByIri"];
  onOpenInExplore: (nodeId: string) => void;
}>) {
  const triples = result.triples ?? [];
  if (triples.length === 0)
    return (
      <EmptyState icon="graph">No triples — the query described nothing.</EmptyState>
    );
  return (
    <>
      <p className="m-0 mb-2.5 text-md text-text">
        <b className="text-accent">{triples.length} triples</b> — the neighbourhood as the
        store holds it.
      </p>
      <ul className="m-0 max-h-[280px] list-none overflow-y-auto rounded-lg border border-border-soft p-0">
        {triples.map((triple, index) => (
          <li
            key={`${triple.p}-${triple.o}-${String(index)}`}
            className="flex flex-wrap items-center gap-2 border-b border-border-soft px-2.5 py-1.5 last:border-b-0"
          >
            <span className="font-mono text-xs text-text-subtle">
              {compactIri(triple.p)}
            </span>
            <ValueCell
              value={triple.o}
              entityByIri={entityByIri}
              onOpenInExplore={onOpenInExplore}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function ResultBody(
  props: Readonly<
    Pick<
      AskTemplateProps,
      "result" | "error" | "running" | "activity" | "entityByIri" | "onOpenInExplore"
    >
  >,
) {
  const { result, error, running, activity } = props;
  if (running) {
    if (activity !== undefined) return <AskActivityView activity={activity} />;
    return (
      <div className="flex items-center gap-2.5 py-6 text-md text-text-muted">
        <Spinner label="Running the query" />
        Running against the published graph…
      </div>
    );
  }
  if (error !== undefined)
    return (
      <div
        role="alert"
        className="rounded-lg border border-danger/40 bg-danger/10 p-3.5 text-md leading-relaxed text-text-muted"
      >
        <b className="block text-text">{error.title}</b>
        {error.detail ?? "The query could not be run."}
      </div>
    );
  if (result === undefined)
    return (
      <EmptyState icon="sparkles" title="Nothing run yet">
        Pick an example, or write SPARQL in the editor and press Run.
      </EmptyState>
    );
  if (result.form === "ASK") return <BooleanResult value={result.boolean === true} />;
  if (result.form === "SELECT")
    return (
      <BindingsResult
        result={result}
        entityByIri={props.entityByIri}
        onOpenInExplore={props.onOpenInExplore}
      />
    );
  return (
    <TriplesResult
      result={result}
      entityByIri={props.entityByIri}
      onOpenInExplore={props.onOpenInExplore}
    />
  );
}

function resultMeta(result: QueryResponse | undefined): string {
  if (result === undefined) return "";
  const size = result.rows?.length ?? result.triples?.length;
  if (size === undefined) return `${result.form} · ${String(result.tookMs)} ms`;
  const more = result.truncated ? "+" : "";
  return `${result.form} · ${String(size)}${more} · ${String(result.tookMs)} ms`;
}

/** The translator's own words about the answer — shown where the question was typed. */
function AskNote({ note }: Readonly<{ note: string }>) {
  return (
    <div
      role="status"
      className="mt-2.5 flex items-start gap-2.5 rounded-lg border border-warn/40 bg-warn/10 p-3 text-md leading-relaxed text-text-muted"
    >
      <span className="mt-0.5 text-warn" aria-hidden>
        <Icon name="zap" size={14} />
      </span>
      <div className="flex-1">{note}</div>
    </div>
  );
}

function QuestionBar({
  question,
  onQuestionChange,
  onAskQuestion,
  asking,
  activity,
  gates = {},
}: Readonly<
  Pick<
    AskTemplateProps,
    "question" | "onQuestionChange" | "onAskQuestion" | "asking" | "activity" | "gates"
  >
>) {
  const askGate = gated(gates.ask, ASK_NOTE);
  const locked = gates.ask !== undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2.5 rounded-full border border-border bg-surface px-4 py-2">
        <span className="text-accent" aria-hidden>
          <Icon name="sparkles" size={16} />
        </span>
        <input
          value={question}
          {...askGate}
          onChange={(event) => {
            if (locked) return;
            onQuestionChange(event.target.value);
          }}
          onKeyDown={(event) => {
            if (locked) return;
            if (event.key === "Enter") onAskQuestion();
          }}
          aria-label="Ask a question in plain language"
          placeholder="Ask in plain language…"
          className="flex-1 border-0 bg-transparent text-md text-text outline-none placeholder:text-text-subtle disabled:cursor-not-allowed"
        />
        <Button
          variant="gradient"
          size="sm"
          onClick={onAskQuestion}
          disabled={asking}
          {...askGate}
        >
          {askButtonLabel(asking, activity)}
        </Button>
      </div>
      <PermissionNote id={ASK_NOTE} reason={gates.ask} className="px-1" />
    </div>
  );
}

/**
 * The line an oxigraph parse error points at, 1-based, from a problem detail
 * like "The store could not run this query: error at 11:5: expected …".
 * Undefined when the failure carries no position (a timeout, say).
 */
export function errorLineNumber(detail: string | undefined): number | undefined {
  const match = /error at (\d+):\d+/.exec(detail ?? "");
  return match ? Number(match[1]) : undefined;
}

/**
 * The SPARQL box, with a line-number gutter so a parse error's "at 11:5" maps to
 * a line the eye can find. `wrap="off"` is load-bearing: a wrapped line would
 * take two rows in the textarea and one in the gutter, and every number below it
 * would lie.
 */
function SparqlEditor({
  value,
  onChange,
  errorLine,
}: Readonly<{
  value: string;
  onChange: (next: string) => void;
  errorLine?: number;
}>) {
  const areaId = useId();
  const gutter = useRef<HTMLDivElement>(null);
  const lines = value.split("\n").length;
  return (
    <Field id={areaId} label="SPARQL query">
      <div className="relative font-mono text-sm leading-relaxed">
        <div
          ref={gutter}
          aria-hidden
          className="pointer-events-none absolute inset-y-px left-px w-9 overflow-hidden rounded-l-md bg-raised py-[9px] pr-2 text-right text-text-subtle select-none"
        >
          {Array.from({ length: lines }, (_, index) => (
            <div
              key={index}
              className={
                index + 1 === errorLine ? "font-semibold text-danger" : undefined
              }
            >
              {index + 1}
            </div>
          ))}
        </div>
        <textarea
          id={areaId}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          onScroll={(event) => {
            if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop;
          }}
          wrap="off"
          spellCheck={false}
          rows={11}
          className={inputClasses(
            undefined,
            "block w-full resize-y min-h-[72px] overflow-auto pl-11 font-mono text-sm leading-relaxed",
          )}
        />
      </div>
    </Field>
  );
}

export function AskTemplate({
  question,
  onQuestionChange,
  onAskQuestion,
  asking,
  activity,
  askNote,
  aiDisabled = false,
  onConnectKey,
  gates = {},
  sparql,
  onSparqlChange,
  onRun,
  running,
  result,
  error,
  examples,
  activeExampleId,
  onPickExample,
  entityByIri,
  onOpenInExplore,
}: Readonly<AskTemplateProps>) {
  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-[1100px] px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Ask"
          tooltip={
            <Tooltip title="Query the published model">
              SPARQL you write here runs against the published graph on a read-only path —
              it can never write. Every answer comes from what is actually stored, so an
              empty result means the model doesn&rsquo;t say.
            </Tooltip>
          }
          sub="Write SPARQL against the published model and get the real answer, rendered to fit its shape: table, boolean or graph."
        />
        <QuestionBar
          question={question}
          onQuestionChange={onQuestionChange}
          onAskQuestion={onAskQuestion}
          asking={asking}
          activity={activity}
          gates={gates}
        />
        {aiDisabled && (
          <ConnectKeyNotice
            className="mt-2.5"
            surface="turn plain-language questions into SPARQL"
            onConnectKey={onConnectKey}
          />
        )}
        {!aiDisabled && askNote !== undefined && <AskNote note={askNote} />}
        <div className="mt-2.5 mb-4 flex flex-wrap items-center gap-1.5">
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
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <SideCard
            title="SPARQL — edit and run"
            className="mb-0"
            actions={
              <Button variant="ghost" size="sm" onClick={onRun} disabled={running}>
                {running ? "Running…" : "Run"}
              </Button>
            }
          >
            <SparqlEditor
              value={sparql}
              onChange={onSparqlChange}
              errorLine={errorLineNumber(error?.detail)}
            />
            <p className="mt-2 mb-0 text-sm leading-[1.5] text-text-subtle">
              Read-only: SELECT, ASK, CONSTRUCT and DESCRIBE. Every branch is a named
              graph, so patterns need{" "}
              <code className="font-mono text-xs">
                GRAPH &lt;{MAIN_GRAPH}&gt; {"{ … }"}
              </code>
              .
            </p>
          </SideCard>
          <SideCard
            title="Result"
            icon="sparkles"
            className="mb-0"
            actions={
              <span className="text-sm text-text-subtle">{resultMeta(result)}</span>
            }
          >
            <ResultBody
              result={result}
              error={error}
              running={running}
              activity={activity}
              entityByIri={entityByIri}
              onOpenInExplore={onOpenInExplore}
            />
            {missingGraphScope(sparql, result) && (
              <p role="status" className="mt-2.5 mb-0 text-sm leading-[1.5] text-warn">
                Nothing matched, and this query names no graph — the default graph is
                empty on purpose. Wrap the pattern in{" "}
                <code className="font-mono text-xs">GRAPH &lt;{MAIN_GRAPH}&gt;</code> and
                run it again.
              </p>
            )}
          </SideCard>
        </div>
        <h2 className="mt-6 mb-2 text-xs font-semibold tracking-[.06em] text-text-subtle uppercase">
          Saved queries
        </h2>
        <div className="flex flex-wrap gap-2">
          {examples.map((example) => (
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
