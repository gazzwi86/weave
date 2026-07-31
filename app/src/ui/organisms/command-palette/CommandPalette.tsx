"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";

import { cx } from "@ui/atoms/cx";
import { Icon, type IconName } from "@ui/atoms/Icon";
import { Kbd } from "@ui/atoms/Kbd";
import { useModalDialog } from "@ui/organisms/feedback/useModalDialog";

/**
 * CommandPalette — the mock's `.palette` (⌘K): glass modal with a search
 * input, grouped rows (Pages / Actions / Entities via config), type-to-filter,
 * ↑↓ + Enter + Esc. Native <dialog> supplies focus trap and top layer.
 */
export interface PaletteItem {
  id: string;
  /** Group label — rendered in first-seen order (mock: Pages, Actions, Entities). */
  group: string;
  name: string;
  /** Right-hand tag; also matched by the filter (mock: "Constitution", "Create"…). */
  type: string;
  icon?: IconName;
  /** Entity kind dot instead of an icon (mock's entity rows). */
  dotColor?: string;
  /** Hidden until the user types (mock: the Entities group). */
  searchOnly?: boolean;
}

export interface CommandPaletteProps {
  open: boolean;
  items: readonly PaletteItem[];
  onSelect: (id: string) => void;
  onClose: () => void;
  placeholder?: string;
}

/**
 * Score a field against a query: substring match ranks by position (0 =
 * best, i.e. starts-with); otherwise fall back to an in-order subsequence
 * match (all query chars appear, not necessarily contiguous), ranked below
 * every substring match and then by how spread out the match is. `undefined`
 * = no match at all. No new dependency (ponytail) — this is the whole
 * fuzzy-matching budget the palette needs.
 */
function fieldScore(text: string, q: string): number | undefined {
  const t = text.toLowerCase();
  const idx = t.indexOf(q);
  if (idx !== -1) return idx;

  let cursor = 0;
  let first = -1;
  let last = -1;
  for (const ch of q) {
    const found = t.indexOf(ch, cursor);
    if (found === -1) return undefined;
    if (first === -1) first = found;
    last = found;
    cursor = found + 1;
  }
  return 1000 + (last - first);
}

function itemScore(item: PaletteItem, q: string): number | undefined {
  const nameScore = fieldScore(item.name, q);
  const typeScore = fieldScore(item.type, q);
  if (nameScore === undefined) return typeScore;
  if (typeScore === undefined) return nameScore;
  return Math.min(nameScore, typeScore);
}

/** Mock's paletteRender filter: no query → hide search-only groups; else fuzzy-match
 *  name/type (substring first, then in-order subsequence), best match first. */
export function filterPalette(
  items: readonly PaletteItem[],
  query: string,
): readonly PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.filter((it) => !it.searchOnly);
  return items
    .map((it) => ({ it, score: itemScore(it, q) }))
    .filter(
      (scored): scored is { it: PaletteItem; score: number } =>
        scored.score !== undefined,
    )
    .sort((a, b) => a.score - b.score)
    .map(({ it }) => it);
}

/** Group labels in first-seen order over the filtered list. */
export function paletteGroups(items: readonly PaletteItem[]): readonly string[] {
  return [...new Set(items.map((it) => it.group))];
}

const optionId = (item: PaletteItem) => `palette-opt-${item.id}`;

export function CommandPalette({
  open,
  items,
  onSelect,
  onClose,
  placeholder = "Search pages, actions and entities…",
}: Readonly<CommandPaletteProps>) {
  const dialogRef = useModalDialog(open);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);

  // Reset to a blank search each time the palette opens (mock's openPalette) —
  // the adjust-state-during-render pattern, not an effect.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setQuery("");
      setSel(0);
    }
  }

  // Ask row: routes free text to the model, same submit path the deleted
  // Explore bottom ask bar used (WorkspaceChrome's `kind === "ask"` palette
  // selection → `/explore?ask=<question>`). Synthesized live from the typed
  // query, not a static item — always last so it never displaces a real match.
  const trimmedQuery = query.trim();
  const askItem: PaletteItem | undefined =
    trimmedQuery === ""
      ? undefined
      : {
          id: `ask:${trimmedQuery}`,
          group: "Ask",
          name: `Ask "${trimmedQuery}"`,
          type: "Ask the model",
          icon: "sparkles",
        };
  const matched = filterPalette(items, query);
  const filtered = askItem === undefined ? matched : [...matched, askItem];
  const clampedSel = Math.min(sel, Math.max(0, filtered.length - 1));

  // Keep the selected row in view while arrowing (mock's scrollIntoView).
  useEffect(() => {
    bodyRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [clampedSel, query]);

  const go = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    onSelect(item.id);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSel(Math.min(clampedSel + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSel(Math.max(clampedSel - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(filtered.at(clampedSel));
    }
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    // A click on the ::backdrop targets the <dialog> itself.
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command palette"
      onClose={() => {
        if (open) onClose();
      }}
      onClick={handleBackdropClick}
      onKeyDown={(event: KeyboardEvent<HTMLDialogElement>) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      className="glass mx-auto mt-[14vh] w-[600px] max-w-[calc(100%-48px)] overflow-hidden p-0 text-text backdrop:bg-[rgb(6_10_18/0.6)] backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
        <span className="opacity-60">
          <Icon name="search" size={15} strokeWidth={2} />
        </span>
        <input
          // The palette exists to type into — the mock focuses it on open.
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-body"
          aria-activedescendant={
            clampedSel < filtered.length ? optionId(filtered[clampedSel]) : undefined
          }
          aria-label="Search pages, actions and entities"
          className="flex-1 border-none bg-transparent text-base font-medium text-text outline-none placeholder:text-text-subtle"
          placeholder={placeholder}
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSel(0);
          }}
          onKeyDown={handleInputKeyDown}
        />
        <span className="rounded-sm border border-border-strong px-1.5 py-0.5 font-mono text-xs text-text-subtle">
          ESC
        </span>
      </div>

      <div
        ref={bodyRef}
        id="palette-body"
        role="listbox"
        aria-label="Results"
        className="max-h-[360px] overflow-y-auto p-2"
      >
        {/* A native <dialog> without `open` is display:none, so this markup is never
         * seen — but it stays in the DOM, and its text (page/action names like "New
         * relationship", "Settings — Models & AI") can still substring-match an
         * unrelated `getByText().first()` elsewhere on the page. Render nothing while
         * closed so the closed palette can't shadow real content. */}
        {/* Matched still counts the Ask row separately — it's always selectable
         * once a query is typed, but "nothing matches" should still say so. */}
        {open && matched.length === 0 && (
          <div className="flex items-center px-2.5 py-2 text-md text-text-subtle">
            Nothing matches — try a page, an action or an entity name.
          </div>
        )}
        {open &&
          filtered.length > 0 &&
          paletteGroups(filtered).map((group) => (
            <div key={group} role="group" aria-label={group}>
              <div
                aria-hidden
                className="px-2.5 pb-1 pt-2 text-sm font-semibold uppercase tracking-[0.06em] text-text-subtle"
              >
                {group}
              </div>
              {filtered
                .filter((it) => it.group === group)
                .map((it) => (
                  <PaletteRow
                    key={it.id}
                    item={it}
                    selected={filtered.indexOf(it) === clampedSel}
                    onHover={() => setSel(filtered.indexOf(it))}
                    onPick={() => go(it)}
                  />
                ))}
            </div>
          ))}
      </div>

      <div className="flex gap-3.5 border-t border-border px-4 py-2.5 text-sm text-text-subtle">
        <span>
          <Kbd>↑↓</Kbd> navigate
        </span>
        <span>
          <Kbd>↵</Kbd> open
        </span>
        <span>
          <Kbd>esc</Kbd> close
        </span>
      </div>
    </dialog>
  );
}

function PaletteRow({
  item,
  selected,
  onHover,
  onPick,
}: Readonly<{
  item: PaletteItem;
  selected: boolean;
  onHover: () => void;
  onPick: () => void;
}>) {
  return (
    // Keyboard handling lives on the combobox input (aria-activedescendant pattern).
    <div
      id={optionId(item)}
      role="option"
      aria-selected={selected}
      className={cx(
        "flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-md transition-colors duration-100",
        selected ? "bg-hover text-text" : "text-text-muted hover:bg-hover",
      )}
      onMouseMove={onHover}
      onClick={onPick}
    >
      {item.dotColor === undefined ? (
        <span className="opacity-70">
          <Icon name={item.icon ?? "search"} size={15} />
        </span>
      ) : (
        <span
          aria-hidden
          className="mx-[3px] h-[9px] w-[9px] shrink-0 rounded-full"
          style={{ background: item.dotColor }}
        />
      )}
      <span className="flex-1">{item.name}</span>
      <span className="text-sm text-text-subtle">{item.type}</span>
    </div>
  );
}
