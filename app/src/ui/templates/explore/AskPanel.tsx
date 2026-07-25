"use client";

import { useState } from "react";

import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";

import type { ExploreAskAnswer } from "./types";

/**
 * AskPanel — the bottom-centre ask pill plus the grounded answer panel
 * (canned state: sentence, entity chips and the generated-SPARQL fold, all
 * derived from the graph by `askAnswerFrom`).
 */
export interface AskPanelProps {
  answer: ExploreAskAnswer;
  /** Answer panel open + canvas spotlight active. */
  active: boolean;
  currentVersion: string;
  onAsk: () => void;
  onClear: () => void;
}

export function AskPanel({
  answer,
  active,
  currentVersion,
  onAsk,
  onClear,
}: Readonly<AskPanelProps>) {
  const [value, setValue] = useState("");
  const [sparqlOpen, setSparqlOpen] = useState(false);

  const ask = () => {
    if (value === "") setValue(answer.question); // mock: empty ask fills the example
    onAsk();
  };

  return (
    <>
      {active && (
        <div className="glass absolute bottom-[86px] left-1/2 z-[24] w-[600px] max-w-[calc(100%-32px)] -translate-x-1/2 px-[18px] py-4">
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
          <p className="m-0 mb-2.5 text-[14.5px] leading-[1.55] text-text">
            {answer.sentence}
          </p>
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
        </div>
      )}
      <div className="absolute bottom-[22px] left-1/2 z-[25] w-[560px] max-w-[calc(100%-32px)] -translate-x-1/2">
        <div className="glass flex items-center gap-2.5 rounded-full px-4 py-[11px]">
          <span aria-hidden className="flex flex-none text-accent">
            <Icon name="sparkles" size={16} />
          </span>
          <input
            aria-label="Ask the model"
            placeholder="Ask the model — “what depends on Square POS?”"
            className="min-w-0 flex-1 border-none bg-transparent text-[15.5px] text-text outline-none placeholder:text-text-subtle"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") ask();
            }}
          />
          <IconButton aria-label="Ask" size="sm" onClick={ask}>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </IconButton>
        </div>
      </div>
    </>
  );
}
