/**
 * A derivation axiom is a SHACL-AF `sh:SPARQLRule` whose `sh:construct` holds a
 * `CONSTRUCT { template } WHERE { body }` query. This module splits that text
 * into its three parts and parses the template into triple patterns —
 * axioms-and-reasoner.md §7.1.
 *
 * Not a SPARQL parser and it does not pretend to be: it is a bracket matcher
 * over a form we REQUIRE (no nested CONSTRUCT, one WHERE block, a flat
 * dot-separated template), and anything it cannot split is refused loudly
 * rather than guessed at (the `shapes.ts` discipline).
 */
import { createHash } from "node:crypto";

import { RDF } from "../store/triples";

/** sha256 hex of a rule's raw SPARQL text (T5). Trimmed first so trailing
 *  whitespace a policy-store round-trip adds/drops never flips the hash. */
export function hashRuleBody(sparql: string): string {
  return createHash("sha256").update(sparql.trim()).digest("hex");
}

export class RuleParseError extends Error {}

export interface RuleParts {
  prologue: string; // PREFIX/BASE lines, may be empty
  template: string; // inside the CONSTRUCT braces
  body: string; // inside the WHERE braces
}

export type TemplateTerm =
  | { kind: "var"; name: string }
  | { kind: "iri"; value: string }
  | { kind: "literal"; value: string; datatype?: string; lang?: string };

export interface TemplatePattern {
  s: TemplateTerm;
  p: TemplateTerm;
  o: TemplateTerm;
}

export interface Rule {
  iri: string; // axiom IRI, or "owlrl:<name>" for the fixed table
  label: string;
  parts: RuleParts;
  patterns: readonly TemplatePattern[]; // parsed template
  // sha256 hex of the raw SPARQL text (T5, council-remediation.md): the same
  // value for the same body text, including the OWL 2 RL builtins — a rule
  // edit changes this, so a `derived_fact` snapshot taken before the edit no
  // longer matches. Computed here, once, so every caller (the axiom row, the
  // derivation snapshot, the proof path's staleness check) reads the same hash.
  bodyHash: string;
}

/** Scans a `'`/`"`-delimited run starting at `s[start]` (the opening quote),
 *  honoring `\`-escapes, and returns the index right after the matching
 *  close, or -1 if none closes before a bare newline or the string ends
 *  (mirrors `"(?:[^"\\\n]|\\.)*"`, char-by-char instead of by regex so no
 *  single pattern carries the whole grammar's complexity). */
function scanQuoted(s: string, start: number, quote: string): number {
  let j = start + 1;
  while (j < s.length) {
    const ch = s[j];
    if (ch === "\n") return -1;
    if (ch === "\\") {
      if (j + 1 >= s.length || s[j + 1] === "\n") return -1;
      j += 2;
      continue;
    }
    if (ch === quote) return j + 1;
    j++;
  }
  return -1;
}

/** Scans a `<...>` IRI starting at `s[start]` (the `<`), and returns the
 *  index right after the matching `>`, or -1 if `<`, `>` or whitespace
 *  appears first (mirrors `<[^<>\s]*>`). */
function scanIri(s: string, start: number): number {
  let j = start + 1;
  while (j < s.length) {
    const ch = s[j];
    if (ch === ">") return j + 1;
    if (ch === "<" || /\s/.test(ch)) return -1;
    j++;
  }
  return -1;
}

interface Blinded {
  text: string;
  /** `toOrig[i]` is the original-string offset of `text[i]`; `toOrig[text.length]`
   *  is the original string's length (the end sentinel). Braces and dots are
   *  never inside a blinded token, so every offset this module looks up came
   *  from a passthrough span and maps back exactly. */
  toOrig: number[];
}

/** One blindable span starting at `s[i]`: a triple/single-quoted literal, an
 *  IRI, or a `#` comment (which runs to end-of-line and is dropped, not
 *  replaced). Returns null when `s[i]` starts none of those, so `blind`'s
 *  loop knows to keep the char as-is. */
function scanBlindable(s: string, i: number): { end: number; isComment: boolean } | null {
  const c = s[i];
  if (s.startsWith('"""', i) || s.startsWith("'''", i)) {
    const close = s.indexOf(c === '"' ? '"""' : "'''", i + 3);
    return { end: close === -1 ? s.length : close + 3, isComment: false };
  }
  if (c === '"' || c === "'") {
    const end = scanQuoted(s, i, c);
    return end === -1 ? null : { end, isComment: false };
  }
  if (c === "<") {
    const end = scanIri(s, i);
    return end === -1 ? null : { end, isComment: false };
  }
  if (c === "#") {
    const nl = s.indexOf("\n", i);
    return { end: nl === -1 ? s.length : nl, isComment: true };
  }
  return null;
}

/** Position-tracked equivalent of `sparql/store.ts`'s `stripLiteralsAndIris`:
 *  blinds every literal/IRI/comment span to a fixed-width placeholder (or
 *  drops a comment entirely) so a brace or dot found in the result can only
 *  be a real structural one, while `toOrig` maps each blinded-string offset
 *  back to its exact spot in `sparql`. Walks char-by-char (rather than one
 *  six-way alternation) so no single regex carries this grammar's whole
 *  complexity. */
function blind(sparql: string): Blinded {
  let text = "";
  const toOrig: number[] = [];
  let i = 0;
  const n = sparql.length;
  while (i < n) {
    const span = scanBlindable(sparql, i);
    if (span === null) {
      text += sparql[i];
      toOrig.push(i);
      i++;
      continue;
    }
    if (!span.isComment) {
      text += sparql[i] === "<" ? "<>" : '""';
      toOrig.push(i, i);
    }
    i = span.end;
  }
  toOrig.push(n);
  return { text, toOrig };
}

/** Finds the matching `}` for the `{` at blind-string index `open`, or -1. */
function matchBrace(blindText: string, open: number): number {
  let depth = 0;
  for (let i = open; i < blindText.length; i++) {
    if (blindText[i] === "{") depth++;
    else if (blindText[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Brace-depth scan over a blinded (literal/IRI-safe), position-tracked copy
 *  of `sparql`. Throws `RuleParseError` on anything it cannot split: nested
 *  CONSTRUCT, missing WHERE, unbalanced braces. */
export function splitConstruct(sparql: string): RuleParts {
  const { text, toOrig } = blind(sparql);
  const constructRe = /\bCONSTRUCT\b/i;
  const constructMatch = constructRe.exec(text);
  if (constructMatch === null) {
    throw new RuleParseError("not a CONSTRUCT query: no CONSTRUCT keyword found");
  }
  const prologue = sparql.slice(0, toOrig[constructMatch.index]);
  let pos = constructMatch.index + constructMatch[0].length;
  const openTemplate = text.indexOf("{", pos);
  if (openTemplate === -1) {
    throw new RuleParseError("CONSTRUCT is missing its { template } block");
  }
  // Anything but whitespace between CONSTRUCT and { means we can't split it —
  // most commonly a second CONSTRUCT (nested) or garbage.
  if (text.slice(pos, openTemplate).trim().length > 0) {
    throw new RuleParseError(
      `unexpected text between CONSTRUCT and its block: '${text.slice(pos, openTemplate).trim()}'`,
    );
  }
  const closeTemplate = matchBrace(text, openTemplate);
  if (closeTemplate === -1) {
    throw new RuleParseError("unbalanced braces in the CONSTRUCT template");
  }
  const template = sparql.slice(toOrig[openTemplate + 1], toOrig[closeTemplate]);

  pos = closeTemplate + 1;
  const whereRe = /\bWHERE\b/i;
  whereRe.lastIndex = pos;
  const rest = text.slice(pos);
  const whereMatch = /\bWHERE\b/i.exec(rest);
  if (whereMatch === null) {
    throw new RuleParseError("CONSTRUCT is missing its WHERE clause");
  }
  const betweenBlocks = rest.slice(0, whereMatch.index).trim();
  if (betweenBlocks.length > 0) {
    if (/\bCONSTRUCT\b/i.test(betweenBlocks)) {
      throw new RuleParseError("nested CONSTRUCT: only one CONSTRUCT block is allowed");
    }
    throw new RuleParseError(`unexpected text before WHERE: '${betweenBlocks}'`);
  }
  pos += whereMatch.index + whereMatch[0].length;
  const openBody = text.indexOf("{", pos);
  if (openBody === -1 || text.slice(pos, openBody).trim().length > 0) {
    throw new RuleParseError("WHERE is missing its { body } block");
  }
  const closeBody = matchBrace(text, openBody);
  if (closeBody === -1) {
    throw new RuleParseError("unbalanced braces in the WHERE body");
  }
  const body = sparql.slice(toOrig[openBody + 1], toOrig[closeBody]);
  return { prologue, template, body };
}

/** `PREFIX px: <iri>` declarations in a prologue, as a `px -> iri` map. */
function parsePrefixes(prologue: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /PREFIX\s+([^\s:]*):\s*<([^>]*)>/gi;
  for (let m = re.exec(prologue); m !== null; m = re.exec(prologue)) {
    map.set(m[1], m[2]);
  }
  return map;
}

const RDF_TYPE = `${RDF}type`;

/** Consumes an optional `^^<iri>`, `^^prefix:local`, or `@lang` suffix
 *  starting at `s[pos]`. Returns `pos` unchanged if nothing there, or if
 *  what's there doesn't fully close (mirrors the optional group in the old
 *  combined regex: a dangling `^^`/`@` is simply left as leftover text for
 *  the caller to reject). */
function suffixEnd(s: string, pos: number): number {
  if (s.startsWith("^^", pos)) {
    if (s[pos + 2] === "<") {
      const close = s.indexOf(">", pos + 3);
      return close === -1 ? pos : close + 1;
    }
    const m = /^[\w-]*:[\w-]*/.exec(s.slice(pos + 2));
    return m !== null && m[0].includes(":") ? pos + 2 + m[0].length : pos;
  }
  if (s[pos] === "@") {
    const m = /^[A-Za-z-]+/.exec(s.slice(pos + 1));
    return m !== null ? pos + 1 + m[0].length : pos;
  }
  return pos;
}

/** One triple-pattern term, matched at the very start of `rest`: `?var`,
 *  `<iri>`, `prefix:name`, `a`, or a literal with an optional
 *  `^^<datatype>`/`@lang` suffix. Tried case-by-case (quote/`<`/`?`
 *  dispatch, then two small fallback regexes) rather than one seven-way
 *  alternation, so no single pattern carries the whole grammar's
 *  complexity. Returns null when `rest` doesn't start with a recognised
 *  term — `[`, `_:`, a path operator, `;`, `,` all fall through to null. */
function nextTermToken(rest: string): string | null {
  const c = rest[0];
  if (c === "?") {
    const m = /^[A-Za-z_]\w*/.exec(rest.slice(1));
    return m === null ? null : "?" + m[0];
  }
  if (c === "<") {
    const end = scanIri(rest, 0);
    return end === -1 ? null : rest.slice(0, end);
  }
  if (rest.startsWith('"""') || rest.startsWith("'''")) {
    const mark = rest.slice(0, 3);
    const close = rest.indexOf(mark, 3);
    if (close === -1) return null;
    return rest.slice(0, suffixEnd(rest, close + 3));
  }
  if (c === '"' || c === "'") {
    const end = scanQuoted(rest, 0, c);
    return end === -1 ? null : rest.slice(0, suffixEnd(rest, end));
  }
  if (c === "a" && (rest.length === 1 || !/\w/.test(rest[1]))) return "a";
  const prefixed = /^[A-Za-z][\w-]*:[\w-]*/.exec(rest);
  return prefixed === null ? null : prefixed[0];
}

function resolveIri(token: string, prefixes: Map<string, string>): string {
  if (token.startsWith("<")) return token.slice(1, -1);
  const colon = token.indexOf(":");
  const prefix = token.slice(0, colon);
  const local = token.slice(colon + 1);
  const base = prefixes.get(prefix);
  if (base === undefined) {
    throw new RuleParseError(`unknown prefix '${prefix}:' in template`);
  }
  return base + local;
}

/** `token` is a quoted literal optionally followed by `^^<iri>`,
 *  `^^prefix:local`, or `@lang` — exactly what `nextTermToken` produces.
 *  The quote boundary is recomputed with the same `scanQuoted` used to find
 *  it, so this never re-derives the split with a fragile end-anchored
 *  regex. */
function parseLiteral(token: string): TemplateTerm {
  let quoteEnd: number;
  let value: string;
  if (token.startsWith('"""') || token.startsWith("'''")) {
    const mark = token.slice(0, 3);
    quoteEnd = token.indexOf(mark, 3) + 3;
    value = token.slice(3, quoteEnd - 3);
  } else {
    quoteEnd = scanQuoted(token, 0, token[0]);
    value = token.slice(1, quoteEnd - 1);
  }
  const suffix = token.slice(quoteEnd);
  if (suffix.startsWith("@")) return { kind: "literal", value, lang: suffix.slice(1) };
  if (suffix.startsWith("^^")) {
    const dtToken = suffix.slice(2);
    // A prefixed datatype cannot be expanded without the prologue at hand;
    // callers only ever build the fixed OWL RL table and W3C fixtures with
    // full <iri> datatypes, so this refuses rather than guesses.
    if (!dtToken.startsWith("<")) {
      throw new RuleParseError(`literal datatype must be a full <iri>: '${dtToken}'`);
    }
    return { kind: "literal", value, datatype: dtToken.slice(1, -1) };
  }
  return { kind: "literal", value };
}

function toTemplateTerm(token: string, prefixes: Map<string, string>): TemplateTerm {
  if (token.startsWith("?")) return { kind: "var", name: token.slice(1) };
  if (token === "a") return { kind: "iri", value: RDF_TYPE };
  if (token.startsWith('"') || token.startsWith("'")) return parseLiteral(token);
  return { kind: "iri", value: resolveIri(token, prefixes) };
}

/** Splits `template` into dot-separated triple sentences at TOP LEVEL dots
 *  only (a dot inside a literal, e.g. "3.5", never splits). */
function splitSentences(template: string): string[] {
  const { text, toOrig } = blind(template);
  const sentences: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ".") {
      sentences.push(template.slice(toOrig[start], toOrig[i]));
      start = i + 1;
    }
  }
  const tail = template.slice(toOrig[start]).trim();
  if (tail.length > 0) sentences.push(tail);
  return sentences.map((s) => s.trim()).filter((s) => s.length > 0);
}

/** Tokenises the template into dot-separated triple patterns. Accepts only:
 *  `?var`, `<iri>`, prefixed names resolvable from the prologue, literals
 *  (with `^^<dt>`/`@lang`), and the keyword `a` (rdf:type). Refuses `[`,
 *  `_:`, `;`, `,` and property paths by throwing `RuleParseError` naming the
 *  leftover token. */
export function parseTemplate(template: string, prologue: string): TemplatePattern[] {
  const prefixes = parsePrefixes(prologue);
  return splitSentences(template).map((sentence) => {
    const tokens: string[] = [];
    let rest = sentence.trimStart();
    while (tokens.length < 3) {
      const token = nextTermToken(rest);
      if (token === null) {
        throw new RuleParseError(
          `refused template token near '${rest.slice(0, 20)}': forbidden syntax`,
        );
      }
      tokens.push(token);
      rest = rest.slice(token.length).trimStart();
    }
    if (rest.length > 0) {
      throw new RuleParseError(
        `template triple has more than three terms, starting at '${rest.slice(0, 20)}'`,
      );
    }
    const [s, p, o] = tokens.map((t) => toTemplateTerm(t, prefixes));
    return { s, p, o };
  });
}

export function compileRule(iri: string, label: string, sparql: string): Rule {
  const parts = splitConstruct(sparql);
  const patterns = parseTemplate(parts.template, parts.prologue);
  return { iri, label, parts, patterns, bodyHash: hashRuleBody(sparql) };
}
