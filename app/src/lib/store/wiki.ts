/**
 * Wiki slices. A page's metadata IS its frontmatter (the baseline's `wiki_page.frontmatter`,
 * where the linked entities are the `resource` key the OKF exporter also reads), and
 * its body is stored as one markdown string, split back into paragraphs on read.
 *
 * `types` is not stored: it is `WikiPageTypeSchema`, and a table would be a second
 * copy of a contract that already exists in code (0003 says so at the section table).
 */
import { getPool, type Executor } from "../db/pool";
import {
  WikiPageTypeSchema,
  type WikiListResponse,
  type WikiPage,
} from "../schemas/wiki";

const META = `jsonb_strip_nulls(jsonb_build_object(
    'id', p.path,
    'title', p.frontmatter->>'title',
    'type', p.frontmatter->>'type',
    'tags', p.frontmatter->'tags',
    'entities', p.frontmatter->'resource',
    'governanceDoc', p.frontmatter->>'governanceDoc',
    'by', p.frontmatter->>'by',
    'when', p.frontmatter->>'when'
  ))`;

const LIST_SQL = `
  SELECT jsonb_build_object(
    'sections', COALESCE((SELECT jsonb_object_agg(key, label) FROM wiki_section), '{}'::jsonb),
    'pages', COALESCE((SELECT jsonb_agg(${META} ORDER BY p.path) FROM wiki_page p), '[]'::jsonb)
  ) AS slice`;

/** Wiki nav: section labels + page metadata, no bodies. */
export async function wikiList(x: Executor = getPool()): Promise<WikiListResponse> {
  const { rows } = await x.query<{ slice: Omit<WikiListResponse, "types"> }>(LIST_SQL);
  return { types: [...WikiPageTypeSchema.options], ...rows[0].slice };
}

// Revisions are authored history with their diff hunks (0003); seq 0 is the most
// recent, so the read path is a plain ORDER BY.
const PAGE_SQL = `
  SELECT ${META} || jsonb_strip_nulls(jsonb_build_object(
    'body', to_jsonb(string_to_array(p.body, E'\\n\\n')),
    'revisions', (
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'who', r.who, 'when', r.when_label, 'what', r.what,
               'diff', (SELECT jsonb_agg(jsonb_build_object('op', d.op, 'text', d.text) ORDER BY d.ix)
                        FROM wiki_revision_diff d WHERE d.revision_id = r.id)
             )) ORDER BY r.seq)
      FROM wiki_revision r WHERE r.page_id = p.id)
  )) AS page
  FROM wiki_page p WHERE p.path = $1`;

/** `null` when no page lives at that path — the route turns that into a 404. */
export async function wikiPage(
  path: string,
  x: Executor = getPool(),
): Promise<WikiPage | null> {
  const { rows } = await x.query<{ page: WikiPage }>(PAGE_SQL, [path]);
  return rows[0]?.page ?? null;
}
