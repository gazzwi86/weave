"use client";

import { useState } from "react";

import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { Spinner } from "@ui/atoms/Spinner";

import type { Problem } from "@/lib/schemas/common";

import type { ExploreAskAnswer } from "./types";

/**
 * AskPanel — the answer surface above the canvas.
 *
 * impl-sync 2026-07-31: the bottom ask pill this used to own moved to the
 * ⌘K palette's Ask row (CommandPalette.tsx) — one input for search, actions
 * and ask instead of two. This panel is now purely the answer surface: the
 * palette's Ask row navigates here with `?ask=`, ExploreTemplate fires
 * `onAsk` off that token (see `askQuestion` prop), and this renders whatever
 * comes back.
 *
 * REAL: the question goes to `POST /api/v1/ask` (NL→SPARQL, one automatic repair,
 * the guarded read-only worker) and everything shown comes back from it — the
 * sentence, the entity chips, the canvas spotlight and the generated SPARQL, all
 * built by `askAnswerFromResult` (derive.ts) from the response and the rendered
 * graph. `note` carries /ask's own honest-empty or could-not-run explanation, the
 * same sentence the /ask screen shows beside its result.
 */
export interface AskPanelProps {
  /** The last answer, or undefined before one has been asked for. */
  answer?: ExploreAskAnswer;
  /** Answer panel open + canvas spotlight active. */
  active: boolean;
  /** True while /ask is translating and running the question. */
  asking?: boolean;
  /** /ask's honest-empty or could-not-run explanation. */
  note?: string;
  /** RFC 9457 problem when the request itself failed. */
  error?: Problem;
  currentVersion: string;
  onClear: () => void;
}

/** The translator's own words about the answer — /ask's AskNote, canvas-sized. */
function AnswerNote({ note }: Readonly<{ note: string }>) {
  return (
    <div
      role="status"
      className="mb-2.5 flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 p-2.5 text-md leading-relaxed text-text-muted"
    >
      <span className="mt-0.5 flex-none text-warn" aria-hidden>
        <Icon name="zap" size={13} />
      </span>
      <div className="flex-1">{note}</div>
    </div>
  );
}

function AnswerBody({
  answer,
  asking,
  note,
  error,
}: Readonly<Pick<AskPanelProps, "answer" | "asking" | "note" | "error">>) {
  const [sparqlOpen, setSparqlOpen] = useState(false);
  if (asking === true)
    return (
      <div className="flex items-center gap-2.5 py-2 text-md text-text-muted">
        <Spinner label="Asking the model" />
        Translating the question and running it…
      </div>
    );
  if (error !== undefined)
    return (
      <div role="alert" className="text-[14.5px] leading-[1.55] text-text">
        <b className="block">{error.title}</b>
        {error.detail ?? "The question could not be answered."}
      </div>
    );
  if (answer === undefined)
    return (
      <p className="m-0 text-[14.5px] leading-[1.55] text-text-muted">
        Ask a question above — Weave translates it to SPARQL and runs it against the
        published graph.
      </p>
    );
  return (
    <>
      {note !== undefined && <AnswerNote note={note} />}
      <p className="m-0 mb-2.5 text-[14.5px] leading-[1.55] text-text">
        {answer.sentence}
      </p>
      {answer.chips.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {answer.chips.map((chip) => (
            <span
              key={chip.label}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface px-2.5 py-1 text-sm text-text-muted"
            >
              <span
                aria-hidden
                className="h-2 w-2 rounded-full"
                style={{ background: chip.color }}
              />
              {chip.label}
            </span>
          ))}
        </div>
      )}
      <button
        type="button"
        className="flex cursor-pointer items-center gap-1 text-sm text-text-subtle transition-colors hover:text-text"
        title="SPARQL is the query language for graphs — like SQL for tables. This is the formal query your question was translated into."
        onClick={() => {
          setSparqlOpen((o) => !o);
        }}
      >
        <Icon name="git" size={11} />
        Generated SPARQL
      </button>
      {sparqlOpen && (
        <pre className="mt-2 overflow-x-auto rounded-md border border-border bg-surface p-2.5 font-mono text-xs leading-relaxed text-text-muted">
          {answer.sparql}
        </pre>
      )}
    </>
  );
}

export function AskPanel({
  answer,
  active,
  asking,
  note,
  error,
  currentVersion,
  onClear,
}: Readonly<AskPanelProps>) {
  if (!active) return null;
  return (
    <div className="glass absolute bottom-[22px] left-1/2 z-[24] w-[600px] max-w-[calc(100%-32px)] -translate-x-1/2 px-[18px] py-4">
      <div className="mb-2 flex items-center gap-2">
        <span aria-hidden className="flex text-accent">
          <Icon name="sparkles" size={14} />
        </span>
        <span className="text-[12px] font-semibold tracking-[.06em] text-text-subtle uppercase">
          Answer · grounded in {currentVersion}
        </span>
        <IconButton
          aria-label="Close answer"
          size="sm"
          className="ml-auto"
          onClick={onClear}
        >
          <Icon name="x" size={13} />
        </IconButton>
      </div>
      <AnswerBody answer={answer} asking={asking} note={note} error={error} />
    </div>
  );
}
