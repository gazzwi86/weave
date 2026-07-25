/**
 * Paginated read helper.
 *
 * .SPEC.md §4 and §7: counts stay derived, structurally. The total is produced by
 * `COUNT(*) OVER()` in the SAME statement as the rows, so it comes off the same
 * filtered scan and cannot disagree with what was rendered. It is what feeds the
 * `X-Total-Count` header in the BFF contract. A second `SELECT count(*)` and any
 * materialised counter are forbidden — this wrapper is what makes the rule
 * unforgettable rather than a convention: callers cannot supply a count and cannot
 * omit one.
 */
import type { Executor } from "./pool";

export interface Page {
  limit: number;
  offset: number;
}

export interface PageResult<T> {
  rows: T[];
  total: number;
}

/**
 * Runs `sql` as a subquery with the window count bolted on, then LIMIT/OFFSET.
 *
 * `sql` must be assembled from module-level constants only, and must carry its own
 * TOTAL ORDER BY (`ORDER BY g, s, p, o`, not `ORDER BY g`) — a partial order lets
 * rows shift between pages. Caller values go in `params`; nothing originating in a
 * request is ever concatenated into the statement text.
 *
 * ponytail: an OFFSET past the end returns no rows, and with no rows there is no
 * window value to read, so `total` reports 0 rather than the real count. Ceiling: a
 * caller that pages blindly past the end sees X-Total-Count: 0. Upgrade path if that
 * ever surfaces: clamp the requested page against the previous total in the caller —
 * NOT a second count query.
 */
export async function queryPage<T>(
  x: Executor,
  sql: string,
  params: readonly unknown[],
  page: Page,
): Promise<PageResult<T>> {
  const limitParam = params.length + 1;
  const paged = `SELECT sub.*, count(*) OVER() AS total_count FROM (${sql}) AS sub
    LIMIT $${String(limitParam)} OFFSET $${String(limitParam + 1)}`;
  const { rows } = await x.query<Record<string, unknown> & { total_count: string }>(
    paged,
    [...params, page.limit, page.offset],
  );
  return {
    // pg returns bigint as text; X-Total-Count must not ship a quoted string.
    total: rows.length === 0 ? 0 : Number(rows[0].total_count),
    rows: rows.map((row) => stripCount(row) as T),
  };
}

function stripCount(row: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...row };
  delete copy.total_count;
  return copy;
}
