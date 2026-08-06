/**
 * Sentence-anchored annotation (.SPEC.md §5 / P5 decisions "Anchor drift: fuzzy
 * re-anchor, else orphan") — a TextQuote-style anchor (`oa:TextQuoteSelector`'s own
 * shape: quote + prefix + suffix context) and its re-anchoring against edited text.
 *
 * This is the provenance mechanism: every AI-extracted claim carries one of these
 * (as `quote` today — the prefix/suffix context lets a future drift pass rebind a
 * quote whose surrounding prose moved, without needing the whole document again).
 *
 * THE RULE:
 *   - exact, unique substring match            → rebind, unmoved
 *   - exact match disambiguated by its context → rebind, unmoved (still "exact":
 *     the quote text itself did not change, only which of several identical
 *     occurrences it was)
 *   - unique match ignoring case/whitespace     → rebind, `moved: true`
 *   - anything else (none, or still ambiguous)  → `orphaned` — provenance is never
 *     silently deleted, so an orphan is reported, not dropped.
 */
const CONTEXT_CHARS = 32;

export interface TextQuoteAnchor {
  quote: string;
  prefix: string;
  suffix: string;
}

export type ReanchorResult =
  | { status: "exact"; index: number }
  | { status: "moved"; index: number }
  | { status: "orphaned" };

/**
 * Captures an anchor for `quote` as it appears in `text` — `null` if the quote is
 * not actually in the text (a caller error: the quote must come from the document
 * it is anchored against).
 *
 * WHITESPACE-NORMALISED, CASE-EXACT. Source markdown soft-wraps; a model rendering
 * a wrapped sentence naturally collapses the line break to a space, and a raw
 * `indexOf` then calls a true quote fabricated. Runs of whitespace on both sides
 * collapse to one space before matching — the verbatim rule itself (exact
 * characters, no case-folding) is unchanged.
 *
 * OFFSETS STAY ORIGINAL. The match is found in normalised space, then mapped back
 * through `normalizeWithMap`'s index map to the real offsets in `text`, so the
 * returned `quote`/`prefix`/`suffix` are sliced from `text` verbatim (including any
 * `\n`) and the UI highlight lands on the actual source passage, not the
 * normalised stand-in.
 */
export function captureAnchor(text: string, quote: string): TextQuoteAnchor | null {
  const { norm: normText, map } = normalizeWithMap(text, { foldCase: false });
  const normQuote = normalizeWithMap(quote, { foldCase: false }).norm;
  const normIndex = normText.indexOf(normQuote);
  if (normIndex === -1) return null;
  const index = map[normIndex];
  const normEnd = normIndex + normQuote.length;
  const end = normEnd < map.length ? map[normEnd] : text.length;
  return {
    quote: text.slice(index, end),
    prefix: text.slice(Math.max(0, index - CONTEXT_CHARS), index),
    suffix: text.slice(end, end + CONTEXT_CHARS),
  };
}

function allIndicesOf(haystack: string, needle: string): number[] {
  if (needle === "") return [];
  const out: number[] = [];
  let from = 0;
  for (;;) {
    const i = haystack.indexOf(needle, from);
    if (i === -1) return out;
    out.push(i);
    from = i + 1;
  }
}

/** Whitespace runs collapsed to one space, WITH a map back to `s`'s own indices.
 * Lowercases too unless `foldCase: false` — `captureAnchor`'s verbatim rule cares
 * about case, `fuzzyMatch`'s drift rule does not. */
function normalizeWithMap(
  s: string,
  { foldCase = true }: { foldCase?: boolean } = {},
): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  let inWs = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/\s/.test(c)) {
      if (!inWs) {
        norm += " ";
        map.push(i);
        inWs = true;
      }
    } else {
      norm += foldCase ? c.toLowerCase() : c;
      map.push(i);
      inWs = false;
    }
  }
  return { norm, map };
}

const normalize = (s: string): string => normalizeWithMap(s).norm;

/** The exact occurrences of `anchor.quote`, disambiguated by prefix/suffix context. */
function exactMatch(anchor: TextQuoteAnchor, text: string): number | null {
  const occurrences = allIndicesOf(text, anchor.quote);
  if (occurrences.length === 1) return occurrences[0];
  if (occurrences.length === 0) return null;
  const withContext = occurrences.filter((i) => {
    const pre = text.slice(Math.max(0, i - anchor.prefix.length), i);
    const suf = text.slice(
      i + anchor.quote.length,
      i + anchor.quote.length + anchor.suffix.length,
    );
    return pre === anchor.prefix && suf === anchor.suffix;
  });
  return withContext.length === 1 ? withContext[0] : null;
}

/** A unique fuzzy (case/whitespace-insensitive) match, mapped back to `text`'s indices. */
function fuzzyMatch(anchor: TextQuoteAnchor, text: string): number | null {
  const { norm: normText, map } = normalizeWithMap(text);
  const normQuote = normalize(anchor.quote);
  const occurrences = allIndicesOf(normText, normQuote);
  if (occurrences.length !== 1) return null;
  return map[occurrences[0]];
}

export function reanchor(anchor: TextQuoteAnchor, changedText: string): ReanchorResult {
  const exact = exactMatch(anchor, changedText);
  if (exact !== null) return { status: "exact", index: exact };
  const fuzzy = fuzzyMatch(anchor, changedText);
  if (fuzzy !== null) return { status: "moved", index: fuzzy };
  return { status: "orphaned" };
}
