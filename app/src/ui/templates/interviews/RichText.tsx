import { Fragment } from "react";
import type { JSX } from "react";

/**
 * RichText — renders the interview fixtures' inline markup (`<b>`, `<i>`,
 * `<span class="mono">`) inside chat bubbles without innerHTML: a one-pass
 * tokenizer over the three tag forms the fixtures actually use; any other
 * tag is stripped to its text.
 */
const TOKEN = /<b>([^<]*)<\/b>|<i>([^<]*)<\/i>|<span class="mono"[^<>]*>([^<]*)<\/span>/g;

/** Remove any stray tags a plain segment might carry. */
const stripTags = (s: string): string => s.replace(/<[^<>]*>/g, "");

export function RichText({ html }: Readonly<{ html: string }>) {
  const parts: JSX.Element[] = [];
  let last = 0;
  let key = 0;
  for (const m of html.matchAll(TOKEN)) {
    // Non-participating groups are undefined at runtime despite the lib typing;
    // widening through a separate binding stops TS re-narrowing them to string.
    const groups = m as readonly (string | undefined)[];
    const [, bold, italic, mono] = groups;
    if (m.index > last) {
      parts.push(<Fragment key={key++}>{stripTags(html.slice(last, m.index))}</Fragment>);
    }
    if (bold !== undefined) {
      parts.push(
        <b key={key++} className="text-text">
          {bold}
        </b>,
      );
    } else if (italic !== undefined) {
      parts.push(<i key={key++}>{italic}</i>);
    } else {
      parts.push(
        <span key={key++} className="font-mono text-2xs">
          {mono}
        </span>,
      );
    }
    last = m.index + m[0].length;
  }
  if (last < html.length) {
    parts.push(<Fragment key={key++}>{stripTags(html.slice(last))}</Fragment>);
  }
  return <>{parts}</>;
}
