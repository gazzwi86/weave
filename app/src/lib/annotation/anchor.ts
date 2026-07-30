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
 *   - exact, unique substring match            -> rebind, unmoved
 *   - exact match disambiguated by its context -> rebind, unmoved (still "exact":
 *     the quote text itself did not change, only which of several identical
 *     occurrences it was)
 *   - unique match ignoring case/whitespace     -> rebind, `moved: true`
 *   - anything else (none, or still ambiguous)  -> `orphaned` — provenance is never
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
 */
export function captureAnchor(text: string, quote: string): TextQuoteAnchor | null {
  const index = text.indexOf(quote);
  if (index === -1) return null;
  return {
    quote,
    prefix: text.slice(Math.max(0, index - CONTEXT_CHARS), index),
    suffix: text.slice(index + quote.length, index + quote.length + CONTEXT_CHARS),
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

/** Lowercased, whitespace runs collapsed to one space, WITH a map back to `s`'s own indices. */
function normalizeWithMap(s: string): { norm: string; map: number[] } {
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
      norm += c.toLowerCase();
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
