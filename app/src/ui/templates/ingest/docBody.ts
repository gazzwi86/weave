import type { WikiBlock, WikiSpan } from "@ui/molecules/wiki-page/WikiPageRenderer";
import type { EntityRef } from "@ui/templates/axioms/axiomsDerive";

import type { Statement } from "@/lib/schemas/governance";

/**
 * Minimal parser turning a stored policy-doc wiki body (the mock's markdown
 * conventions) into `WikiPageRenderer` blocks: `## ` headings, `{{stmt:Name}}`
 * annotation highlights (the extracted statement, quoted at its source
 * sentence), `{{ent:id}}` entity chips and `[[path|label]]` wikilinks. Other
 * inline HTML is flattened to plain text — the governance drawer is a quick
 * read, not the full wiki editor. Index-based scanning throughout (the sonar
 * super-linear-regex rule bans the regex version).
 */

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&rsquo;": "’",
  "&lsquo;": "‘",
  "&ldquo;": "“",
  "&rdquo;": "”",
  "&ndash;": "–",
  "&mdash;": "—",
  "&nbsp;": " ",
};

/** Strip `<…>` tags and decode the handful of entities the mock bodies use. */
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

function statementSpan(name: string, statements: readonly Statement[]): WikiSpan {
  const statement = statements.find((s) => s.name === name);
  if (statement === undefined) return { kind: "i", text: name };
  return {
    kind: "annotation",
    text: statement.quote,
    card: `${statement.name} — extracted statement (${statement.rfc}). oa:Annotation · prov:wasQuotedFrom ${statement.document} ${statement.section}`,
  };
}

interface Token {
  start: number;
  end: number;
  span: WikiSpan;
}

/** Earliest \{\{stmt:…\}\} / \{\{ent:…\}\} / [[path|label]] token at or after `from`. */
function nextToken(
  text: string,
  from: number,
  statements: readonly Statement[],
  entities: Readonly<Partial<Record<string, EntityRef>>>,
): Token | null {
  const candidates: Token[] = [];
  const brace = text.indexOf("{{", from);
  if (brace >= 0) {
    const close = text.indexOf("}}", brace);
    if (close >= 0) {
      const inner = text.slice(brace + 2, close);
      if (inner.startsWith("stmt:"))
        candidates.push({
          start: brace,
          end: close + 2,
          span: statementSpan(inner.slice(5), statements),
        });
      else if (inner.startsWith("ent:")) {
        const id = inner.slice(4);
        const ref = entities[id];
        candidates.push({
          start: brace,
          end: close + 2,
          span: { kind: "entity", id, label: ref?.label ?? id, color: ref?.color },
        });
      }
    }
  }
  const link = text.indexOf("[[", from);
  if (link >= 0) {
    const close = text.indexOf("]]", link);
    const pipe = text.indexOf("|", link);
    if (close >= 0 && pipe > link && pipe < close)
      candidates.push({
        start: link,
        end: close + 2,
        span: {
          kind: "wikilink",
          path: text.slice(link + 2, pipe),
          label: text.slice(pipe + 1, close),
        },
      });
  }
  let earliest: Token | null = null;
  for (const candidate of candidates)
    if (earliest === null || candidate.start < earliest.start) earliest = candidate;
  return earliest;
}

function paragraphSpans(
  text: string,
  statements: readonly Statement[],
  entities: Readonly<Partial<Record<string, EntityRef>>>,
): WikiSpan[] {
  const spans: WikiSpan[] = [];
  let cursor = 0;
  for (;;) {
    const token = nextToken(text, cursor, statements, entities);
    if (token === null) break;
    const before = plainText(text.slice(cursor, token.start));
    if (before !== "") spans.push(before);
    spans.push(token.span);
    cursor = token.end;
  }
  const tail = plainText(text.slice(cursor));
  if (tail !== "") spans.push(tail);
  return spans;
}

/** Body paragraphs → renderer blocks. */
export function parseDocBody(
  body: readonly string[],
  statements: readonly Statement[],
  entities: Readonly<Partial<Record<string, EntityRef>>>,
): WikiBlock[] {
  return body.map((paragraph) =>
    paragraph.startsWith("## ")
      ? { kind: "heading", spans: [plainText(paragraph.slice(3))] }
      : { kind: "paragraph", spans: paragraphSpans(paragraph, statements, entities) },
  );
}
