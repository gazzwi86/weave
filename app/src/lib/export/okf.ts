/**
 * OKF bundle emitter — wiki pages out as Markdown with YAML frontmatter.
 *
 * The bundle shape is exactly what `docs/scripts/generate_graph.py` parses (that
 * script is the docs-side twin of the product's wiki→triples compiler): a tree of
 * `.md` files, each opening with a `---` fenced YAML mapping, `[[wikilinks]]` in the
 * body. Emitting the same shape is what makes the exported bundle compile to RDF
 * with the same mapping a customer's wiki does.
 *
 * Pure module: no database, no clock. `wiki_page.updated_at` deliberately never
 * reaches here — a per-page timestamp in the frontmatter would change the bytes on
 * every re-export and destroy the diff guarantee.
 */

export interface WikiPage {
  path: string;
  body: string;
  frontmatter: Record<string, unknown>;
}

/** Always-quoted scalar: sidesteps YAML's `yes`/`no`/`null`/`1.0` coercion traps. */
function quoted(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
}

/**
 * ponytail: numbers and booleans go out bare (unambiguous in YAML), strings are
 * always double-quoted, and anything else — nested maps, nulls — is JSON-encoded
 * into a quoted string. Ceiling: a nested frontmatter object round-trips as a JSON
 * string rather than a YAML mapping. Upgrade path if the wiki ever grows nested
 * frontmatter that must stay structured: recurse with block indentation here; the
 * key sort is already the hard part.
 */
function scalar(value: unknown): string {
  if (typeof value === "string") return quoted(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  // Everything here came out of a jsonb column, so JSON.stringify always returns.
  return quoted(JSON.stringify(value));
}

function line(key: string, value: unknown): string {
  if (Array.isArray(value)) return `${key}: [${value.map(scalar).join(", ")}]`;
  return `${key}: ${scalar(value)}`;
}

/** YAML mapping with keys sorted — key order in jsonb is not something to trust. */
export function renderFrontmatter(frontmatter: Record<string, unknown>): string {
  const keys = Object.keys(frontmatter).sort((a, b) => (a < b ? -1 : 1));
  return keys.map((k) => line(k, frontmatter[k])).join("\n");
}

/** `.md`-suffixed, relative, no `..` or leading slash — this becomes a tar entry name. */
export function bundlePath(path: string): string {
  const clean = path
    .split("/")
    .filter((seg) => seg !== "" && seg !== "." && seg !== "..")
    .join("/");
  if (clean === "") throw new Error(`unusable wiki page path: ${path}`);
  return clean.endsWith(".md") ? clean : `${clean}.md`;
}

/** One page as its file bytes: `---` frontmatter fence, then the body. */
export function renderPage(page: WikiPage): string {
  const body = page.body.endsWith("\n") ? page.body : `${page.body}\n`;
  return `---\n${renderFrontmatter(page.frontmatter)}\n---\n\n${body}`;
}
