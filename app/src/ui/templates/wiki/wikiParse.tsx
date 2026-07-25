import type { WikiBlock, WikiSpan } from "@ui/molecules/wiki-page/WikiPageRenderer";

/**
 * wikiParse — converts the wiki slice's markdown-mock body strings
 * (`## ` headings, `<b>/<i>`, `[[path|label]]` wikilinks, `{{ent:id}}` entity
 * chips, `{{stmt:Name}}` extracted-statement annotations, `{{gap:name}}`
 * unlinked mentions) into the typed block model `WikiPageRenderer` renders.
 * Index-based scanning, like `templates/governance/docBody.ts` (the sonar
 * super-linear-regex rule bans the regex tokenizer version).
 */
export interface WikiEntityRef {
  id: string;
  label: string;
  /** Kind hue for chips and coverage dots. */
  color: string;
  kindLabel: string;
  /** Stable `bellbird:<kind>/<slug>` IRI — what the editor inserts as an entity link. */
  iri?: string;
}

export interface WikiStatementRef {
  name: string;
  quote: string;
  document: string;
  section: string;
  rfc: string;
  shape?: string;
}

export interface WikiParseContext {
  entities: ReadonlyMap<string, WikiEntityRef>;
  statements: ReadonlyMap<string, WikiStatementRef>;
}

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&gt;": ">",
  "&lt;": "<",
  "&rsquo;": "’",
  "&ldquo;": "“",
  "&rdquo;": "”",
  "&nbsp;": " ",
};

/** Strip stray `<…>` tags, then decode the handful of entities the fixtures use. */
export function plainText(html: string): string {
  let text = "";
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      text += html.slice(i);
      break;
    }
    text += html.slice(i, lt);
    const gt = html.indexOf(">", lt);
    if (gt < 0) {
      text += html.slice(lt);
      break;
    }
    i = gt + 1;
  }
  for (const [entity, char] of Object.entries(ENTITIES))
    text = text.replaceAll(entity, char);
  return text;
}

function statementCard(stmt: WikiStatementRef): React.ReactNode {
  return (
    <>
      <b className="mb-[3px] block text-text">
        Extracted statement
        {stmt.shape !== undefined ? ` → ${stmt.shape}` : " — recorded only"}
      </b>
      <span className="font-mono text-2xs">
        oa:Annotation · prov:wasQuotedFrom · {stmt.document} {stmt.section}
      </span>
      <span className="mt-[5px] block">
        {stmt.rfc} → its card lives on the Governance statements tab.
      </span>
    </>
  );
}

function gapCard(name: string): React.ReactNode {
  return (
    <>
      <b className="mb-[3px] block text-text">Unlinked mention</b>
      <span>
        AI found no matching entity for ‘{name}’ in the model — proposing it stages an ADD
        change on a proposal.
      </span>
    </>
  );
}

/** `{{ent:…}}` / `{{stmt:…}}` / `{{gap:…}}` → the matching typed span. */
function chipSpan(inner: string, ctx: WikiParseContext): WikiSpan {
  const sep = inner.indexOf(":");
  const kind = inner.slice(0, sep);
  const value = inner.slice(sep + 1);
  if (kind === "ent") {
    const ent = ctx.entities.get(value);
    return ent === undefined
      ? { kind: "i", text: value }
      : { kind: "entity", id: ent.id, label: ent.label, color: ent.color };
  }
  if (kind === "stmt") {
    const stmt = ctx.statements.get(value);
    return stmt === undefined
      ? { kind: "i", text: value }
      : { kind: "annotation", text: stmt.quote, card: statementCard(stmt) };
  }
  return {
    kind: "annotation",
    text: `‘${value}’ isn’t in the model — propose adding it?`,
    card: gapCard(value),
  };
}

function linkSpan(inner: string, ctx: WikiParseContext): WikiSpan {
  const sep = inner.indexOf("|");
  const path = sep < 0 ? inner : inner.slice(0, sep);
  const label = plainText(sep < 0 ? inner : inner.slice(sep + 1));
  // A CURIE path (`bellbird:kind/slug`, has a colon) is an entity-IRI link, not a
  // wiki-page link — render it as the same entity chip as `{{ent:id}}`. Page ids
  // (`domains/kitchen/…`) have no colon and stay wikilinks. Reverse-map the IRI to
  // its node for the chip's color + navigable id; unknown IRIs still chip, not
  // nav to a non-existent page.
  if (path.includes(":")) {
    for (const ent of ctx.entities.values())
      if (ent.iri === path)
        return { kind: "entity", id: ent.id, label: ent.label, color: ent.color };
    return { kind: "entity", id: path, label };
  }
  return { kind: "wikilink", path, label };
}

type SpanMaker = (inner: string, ctx: WikiParseContext) => WikiSpan;

const DELIMS: readonly [open: string, close: string, make: SpanMaker][] = [
  ["{{", "}}", chipSpan],
  ["[[", "]]", (inner, ctx) => linkSpan(inner, ctx)],
  // Markdown emphasis — what the markdown-native editor writes. `**` MUST precede
  // `*`, or `**bold**` tokenizes as an empty italic. Legacy `<b>/<i>` fixtures below
  // still parse, so the body round-trips whichever form it was authored in.
  ["**", "**", (inner) => ({ kind: "b", text: plainText(inner) })],
  ["*", "*", (inner) => ({ kind: "i", text: plainText(inner) })],
  ["<b>", "</b>", (inner) => ({ kind: "b", text: plainText(inner) })],
  ["<i>", "</i>", (inner) => ({ kind: "i", text: plainText(inner) })],
];

function nextToken(
  text: string,
  i: number,
  ctx: WikiParseContext,
): { span: WikiSpan; next: number } | null {
  for (const [open, close, make] of DELIMS) {
    if (!text.startsWith(open, i)) continue;
    const end = text.indexOf(close, i + open.length);
    if (end < 0) continue;
    return {
      span: make(text.slice(i + open.length, end), ctx),
      next: end + close.length,
    };
  }
  return null;
}

export function parseInline(text: string, ctx: WikiParseContext): WikiSpan[] {
  const spans: WikiSpan[] = [];
  let buf = "";
  let i = 0;
  const flush = () => {
    if (buf !== "") {
      spans.push(plainText(buf));
      buf = "";
    }
  };
  while (i < text.length) {
    const token = nextToken(text, i, ctx);
    if (token === null) {
      buf += text[i];
      i += 1;
    } else {
      flush();
      spans.push(token.span);
      i = token.next;
    }
  }
  flush();
  return spans;
}

/** Body strings → typed blocks (`## ` prefix ⇒ heading). */
export function parseBody(body: readonly string[], ctx: WikiParseContext): WikiBlock[] {
  return body.map((par) =>
    par.startsWith("## ")
      ? { kind: "heading", spans: parseInline(par.slice(3), ctx) }
      : { kind: "paragraph", spans: parseInline(par, ctx) },
  );
}
