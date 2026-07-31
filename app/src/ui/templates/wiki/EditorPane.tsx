"use client";

import { useMemo, useRef, useState } from "react";

import CodeMirror, { oneDark, oneDarkTheme } from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { Button } from "@ui/atoms/Button";
import { SearchInput } from "@ui/atoms/SearchInput";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { WikiPageRenderer } from "@ui/molecules/wiki-page/WikiPageRenderer";

import { Drawer } from "@ui/organisms/feedback/Drawer";

import { slug } from "@/lib/iri";
import type { WikiPage, WikiPageMeta } from "@/lib/schemas/wiki";

import { parseBody, type WikiEntityRef, type WikiStatementRef } from "./wikiParse";

/**
 * EditorPane — the wiki's markdown-native editor. The source of truth is the raw
 * markdown buffer (CodeMirror 6 via `@uiw/react-codemirror`): what you edit is
 * what round-trips through `wikiParse`, so there's no WYSIWYG serializer to make
 * "questionable markdown". CM's history gives real undo/redo (⌘Z) across every
 * edit — including headings — and the toolbar just wraps/prefixes the selection
 * with markdown, so those edits undo too. The Create-link Drawer searches wiki
 * pages + ontology entities and inserts an OKF wikilink (`[[page-id|title]]`) or
 * an entity-IRI link (`[[bellbird:kind/slug|label]]`) — never an app-page link.
 */
export interface EditorPaneProps {
  page: WikiPage;
  /** Link-search corpus (sibling pages). */
  pages: readonly WikiPageMeta[];
  entities: readonly WikiEntityRef[];
  /** Extracted-statement lookup — the preview's annotation hover cards. */
  statements?: ReadonlyMap<string, WikiStatementRef>;
  onCancel: () => void;
  onSave: () => void;
}

/** Naive but linear tag→markdown swap — the fixtures use well-formed `<b>/<i>`. */
function toMarkdown(par: string): string {
  return par
    .replaceAll("<b>", "**")
    .replaceAll("</b>", "**")
    .replaceAll("<i>", "*")
    .replaceAll("</i>", "*");
}

/** Fallback IRI when an entity ref lacks one — the container doesn't thread `iri` yet. */
function entityIri(e: WikiEntityRef): string {
  return e.iri ?? `bellbird:${slug(e.kindLabel)}/${slug(e.label)}`;
}

/**
 * Editor chrome themed to the app's dark-glass tokens: transparent background so
 * the surrounding glass box shows through, app text/caret/selection colours, and
 * `lineWrapping` (added as an extension) so long lines wrap instead of clipping at
 * the box edge. `oneDark` supplies the markdown syntax-highlight colours; this
 * theme is the only theme in play so the chrome (bg/caret/selection) is exact.
 * ponytail: syntax colours are oneDark's generic dark palette, not token-exact
 * (accent links / muted YAML keys) — HighlightStyle.define + \@lezer/highlight tags
 * aren't reachable under this app's pnpm deps. Add \@codemirror/language +
 * \@codemirror/lang-yaml to get token-exact colours and real YAML tokenisation.
 */
const editorTheme = EditorView.theme(
  {
    "&": { backgroundColor: "transparent", fontSize: "13.5px" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      lineHeight: "1.6",
    },
    ".cm-content": {
      color: "var(--color-text)",
      padding: "12px 8px",
      caretColor: "var(--color-accent)",
    },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-accent)" },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
      backgroundColor: "var(--color-accent-soft)",
    },
    ".cm-activeLine": { backgroundColor: "transparent" },
  },
  { dark: true },
);

/** oneDark's markdown/emphasis highlight, without its slate background theme
 * (dropped by reference) so `editorTheme`'s transparent glass chrome stays exact. */
const syntaxHighlight = (oneDark as readonly Extension[]).filter(
  (ext) => ext !== oneDarkTheme,
);

/** Seed the buffer: YAML frontmatter (criterion 4) + the body as clean markdown. */
function initialDoc(page: WikiPage, entities: readonly WikiEntityRef[]): string {
  const byId = new Map(entities.map((e) => [e.id, e]));
  const resources = page.entities.map((id) => {
    const e = byId.get(id);
    return e === undefined ? id : entityIri(e);
  });
  const fm = [
    "---",
    `type: ${page.type}`,
    `title: ${page.title}`,
    `tags: [${page.tags.join(", ")}]`,
    ...(resources.length > 0
      ? ["resource:", ...resources.map((r) => `  - ${r}`)]
      : ["resource: []"]),
    "---",
    "",
  ].join("\n");
  return fm + "\n" + page.body.map(toMarkdown).join("\n\n") + "\n";
}

/** Strips the leading `---…---` YAML frontmatter block, if any. */
function stripFrontmatter(doc: string): string {
  if (!doc.startsWith("---")) return doc;
  const end = doc.indexOf("\n---", 3);
  return end < 0 ? doc : doc.slice(end + 4);
}

/** Live buffer → the same paragraph strings `wikiParse.parseBody` renders for
 *  the read view — blank-line-separated, so the preview matches what Save
 *  will actually persist (`WikiPage.body`'s shape). */
function bodyOf(doc: string): string[] {
  return stripFrontmatter(doc)
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
}

export function EditorPane({
  page,
  pages,
  entities,
  statements,
  onCancel,
  onSave,
}: Readonly<EditorPaneProps>) {
  const viewRef = useRef<EditorView | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [doc] = useState(() => initialDoc(page, entities));
  const [content, setContent] = useState(doc);

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const previewBlocks = useMemo(
    () =>
      parseBody(bodyOf(content), {
        entities: entityMap,
        statements: statements ?? new Map(),
      }),
    [content, entityMap, statements],
  );

  /** Wrap the current selection with a markdown marker (bold/italic). Undoable. */
  const wrap = (marker: string) => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const inner = view.state.sliceDoc(from, to);
    view.dispatch(view.state.replaceSelection(`${marker}${inner}${marker}`));
    view.focus();
  };

  /** Prefix the caret's line (heading / list). Undoable. */
  const prefixLine = (prefix: string) => {
    const view = viewRef.current;
    if (!view) return;
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    view.dispatch({ changes: { from: line.from, insert: prefix } });
    view.focus();
  };

  const insert = (text: string) => {
    const view = viewRef.current;
    if (view) {
      view.dispatch(view.state.replaceSelection(text));
      view.focus();
    }
    setLinkOpen(false);
  };

  const q = query.trim().toLowerCase();
  const pageHits = pages
    .filter((p) => q === "" || p.title.toLowerCase().includes(q) || p.id.includes(q))
    .slice(0, 6);
  const entityHits = entities
    .filter((e) => q === "" || e.label.toLowerCase().includes(q))
    .slice(0, 6);

  const toolBtn =
    "flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-sm border border-border-strong bg-raised px-1.5 text-sm text-text-muted hover:border-accent hover:text-text";

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="m-0 flex-1 text-[17px] font-semibold text-text-muted">
          Editing — {page.title}
        </h2>
        <Button size="md" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="gradient" size="md" onClick={onSave}>
          Save to proposal
        </Button>
      </div>
      <div className="mb-2 flex items-center gap-1.5 rounded-md border border-border bg-surface p-1.5">
        <button
          type="button"
          title="Bold"
          className={toolBtn}
          onClick={() => {
            wrap("**");
          }}
        >
          <b>B</b>
        </button>
        <button
          type="button"
          title="Italic"
          className={toolBtn}
          onClick={() => {
            wrap("*");
          }}
        >
          <i>I</i>
        </button>
        <button
          type="button"
          title="Heading"
          className={cx(toolBtn, "font-bold")}
          onClick={() => {
            prefixLine("## ");
          }}
        >
          H
        </button>
        <button
          type="button"
          title="Bullet list"
          className={toolBtn}
          onClick={() => {
            prefixLine("- ");
          }}
        >
          ••
        </button>
        <span aria-hidden className="mx-1 h-4 w-px bg-border-strong" />
        <button
          type="button"
          title="Create link — search wiki pages and entities; inserts a wikilink or an entity IRI chip"
          className={cx(toolBtn, "gap-1.5 px-2")}
          onClick={() => {
            setQuery("");
            setLinkOpen(true);
          }}
        >
          <Icon name="graph" size={12} />
          Create link
        </button>
        <span className="ml-auto pr-1.5 text-xs text-text-subtle">
          Markdown — source of truth
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div
          className="overflow-hidden rounded-lg border border-border-strong text-md"
          aria-label="Page body"
        >
          <CodeMirror
            value={doc}
            theme="none"
            height="360px"
            // CodeMirror gotcha: indentWithTab is a top-level <CodeMirror> prop in
            // @uiw/react-codemirror, NOT a basicSetup key — basicSetup={{ indentWithTab: false }}
            // type-checks but silently does nothing, and Tab re-traps focus (keyboard trap).
            indentWithTab={false}
            extensions={[
              markdown(),
              EditorView.lineWrapping,
              syntaxHighlight,
              editorTheme,
            ]}
            basicSetup={{
              lineNumbers: false,
              foldGutter: false,
              highlightActiveLine: false,
            }}
            onCreateEditor={(view) => {
              viewRef.current = view;
            }}
            onChange={(value) => {
              setContent(value);
            }}
          />
        </div>
        {/* Live preview — the same WikiPageRenderer the read view uses, fed by
            the CM buffer through wikiParse, so what's typed here is exactly
            what Save will render once it's the confirmed page body. */}
        <div
          className="overflow-y-auto rounded-lg border border-border-strong p-3 text-md"
          style={{ height: "360px" }}
          aria-label="Live preview"
        >
          <WikiPageRenderer
            blocks={previewBlocks}
            onWikilink={() => undefined}
            onEntity={() => undefined}
          />
        </div>
      </div>
      <Drawer
        open={linkOpen}
        title="Create link"
        onClose={() => {
          setLinkOpen(false);
        }}
      >
        <div className="flex flex-col gap-3 p-5">
          <SearchInput
            aria-label="Search pages and entities"
            placeholder="Search wiki pages and entities…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
          {pageHits.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-[.06em] text-text-subtle">
                Wiki pages
              </div>
              {pageHits.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-sm border-none bg-transparent px-2 py-1.5 text-left text-md text-text hover:bg-hover"
                  onClick={() => {
                    insert(`[[${p.id}|${p.title}]]`);
                  }}
                >
                  <span className="text-accent">
                    <Icon name="scroll" size={13} />
                  </span>
                  <span>{p.title}</span>
                  <span className="ml-auto font-mono text-xs text-text-subtle">
                    {p.id}.md
                  </span>
                </button>
              ))}
            </div>
          )}
          {entityHits.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-[.06em] text-text-subtle">
                Entities — inserted as IRI links
              </div>
              {entityHits.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-sm border-none bg-transparent px-2 py-1.5 text-left text-md text-text hover:bg-hover"
                  onClick={() => {
                    insert(`[[${entityIri(e)}|${e.label}]]`);
                  }}
                >
                  <span
                    aria-hidden
                    className="h-[9px] w-[9px] flex-none rounded-full"
                    style={{ background: e.color }}
                  />
                  <span>{e.label}</span>
                  <span className="ml-auto text-xs text-text-subtle">{e.kindLabel}</span>
                </button>
              ))}
            </div>
          )}
          {pageHits.length === 0 && entityHits.length === 0 && (
            <p className="m-0 text-md text-text-subtle">
              Nothing matches — try a page title or an entity name.
            </p>
          )}
        </div>
      </Drawer>
    </div>
  );
}
