import { Fragment } from "react";
import type { JSX, ReactNode } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * WikiPageRenderer — renders the mock's wiki page model (`.wk-body`):
 * headings and paragraphs of typed inline spans — plain/bold/italic text,
 * wikilink chips (mock `.wikilink` → `onWikilink`), entity IRI chips
 * (mock `.wk-ent` → `onEntity`), and highlighted annotation spans
 * (mock `.wk-stmt`) that reveal a hover-card slot on hover/focus.
 */
export type WikiSpan =
  | string
  | { kind: "b" | "i"; text: string }
  | { kind: "wikilink"; path: string; label: string }
  | { kind: "entity"; id: string; label: string; color?: string }
  | { kind: "annotation"; text: string; card?: ReactNode };

export interface WikiBlock {
  kind: "heading" | "paragraph";
  spans: readonly WikiSpan[];
}

export interface WikiPageRendererProps {
  /** Page title (mock `.wk-head h2`); omit when the header is rendered elsewhere. */
  title?: string;
  blocks: readonly WikiBlock[];
  onWikilink: (path: string) => void;
  onEntity: (id: string) => void;
  className?: string;
}

interface SpanCtx {
  onWikilink: (path: string) => void;
  onEntity: (id: string) => void;
}

function AnnotationSpan({ text, card }: Readonly<{ text: string; card?: ReactNode }>) {
  return (
    <span
      tabIndex={0}
      className="group relative cursor-pointer rounded-[3px] border-b border-dashed border-kind-policy bg-kind-policy/13 px-0.5 text-text hover:bg-kind-policy/25"
    >
      {text}
      {card !== undefined && (
        <span className="absolute bottom-[calc(100%+7px)] left-0 z-[60] hidden w-[290px] cursor-default rounded-[10px] border border-border-strong bg-overlay px-[13px] py-[11px] text-sm leading-[1.55] text-text-muted shadow-overlay group-hover:block group-focus-within:block">
          {card}
        </span>
      )}
    </span>
  );
}

function renderSpan(span: WikiSpan, key: number, ctx: SpanCtx): JSX.Element {
  if (typeof span === "string") return <Fragment key={key}>{span}</Fragment>;
  switch (span.kind) {
    case "b":
      return (
        <b key={key} className="text-text">
          {span.text}
        </b>
      );
    case "i":
      return <i key={key}>{span.text}</i>;
    case "wikilink":
      return (
        <button
          key={key}
          type="button"
          title={`[[${span.path}]]`}
          onClick={() => {
            ctx.onWikilink(span.path);
          }}
          className="cursor-pointer border-0 border-b border-dashed border-accent/55 bg-transparent p-0 font-[inherit] text-[length:inherit] text-accent hover:border-solid hover:bg-accent-soft"
        >
          {span.label}
        </button>
      );
    case "entity":
      return (
        <button
          key={key}
          type="button"
          onClick={() => {
            ctx.onEntity(span.id);
          }}
          className="inline-flex cursor-pointer items-baseline gap-[5px] whitespace-nowrap rounded-full border border-border-strong bg-overlay px-[7px] pb-px align-baseline font-[inherit] text-md text-text hover:border-accent hover:text-accent"
        >
          {span.color !== undefined && (
            <i
              aria-hidden
              className="h-[7px] w-[7px] flex-none self-center rounded-full not-italic"
              style={{ background: span.color }}
            />
          )}
          {span.label}
        </button>
      );
    case "annotation":
      return <AnnotationSpan key={key} text={span.text} card={span.card} />;
  }
}

export function WikiPageRenderer({
  title,
  blocks,
  onWikilink,
  onEntity,
  className,
}: Readonly<WikiPageRendererProps>) {
  const ctx: SpanCtx = { onWikilink, onEntity };
  return (
    <article className={cx("max-w-[680px]", className)}>
      {title !== undefined && (
        <h2 className="mb-1.5 text-[22px] font-bold tracking-[-0.01em] text-text">
          {title}
        </h2>
      )}
      {blocks.map((block, b) =>
        block.kind === "heading" ? (
          <h3 key={b} className="mb-2 mt-[22px] text-base font-bold text-text">
            {block.spans.map((s, i) => renderSpan(s, i, ctx))}
          </h3>
        ) : (
          <p key={b} className="mb-3.5 text-md leading-[1.75] text-text-muted">
            {block.spans.map((s, i) => renderSpan(s, i, ctx))}
          </p>
        ),
      )}
    </article>
  );
}
