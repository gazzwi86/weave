/**
 * RFC 7644 (SCIM) §3.4.2.2-style filtering — the practical subset the UI needs:
 *
 *   filter = clause *( SP "and" SP clause )
 *   clause = attr SP ("eq"|"ne"|"co"|"sw") SP quoted-value
 *          | attr SP "pr"
 *
 * Examples:  kind eq "task"     name co "loyal" and status eq "draft"
 * `or`, grouping and nested attributes are out of scope for the mock BFF.
 */

export interface FilterClause {
  attr: string;
  op: "eq" | "ne" | "co" | "sw" | "pr";
  value?: string;
}

const PR_RE = /^(\w+) pr$/;
const CMP_RE = /^(\w+) (eq|ne|co|sw) "([^"]*)"$/;

export class FilterError extends Error {}

export function parseFilter(filter: string): FilterClause[] {
  // ponytail: literal " and " string split, no real tokenizer — a quoted value
  // containing the substring " and " will mis-parse. Accepted subset (no or/
  // grouping/nested-attributes) per this file's header comment — add a real
  // parser only if a page actually needs or/grouping, don't silently "fix" this.
  return filter.split(" and ").map((raw): FilterClause => {
    const clause = raw.trim();
    const pr = PR_RE.exec(clause);
    if (pr) return { attr: pr[1], op: "pr" };
    const m = CMP_RE.exec(clause);
    if (!m) throw new FilterError(`Unparseable clause: '${clause}'`);
    return { attr: m[1], op: m[2] as FilterClause["op"], value: m[3] };
  });
}

function matchesClause(item: Record<string, unknown>, c: FilterClause): boolean {
  const raw = item[c.attr];
  if (c.op === "pr") return raw !== undefined && raw !== null && raw !== "";
  // Only scalar attributes are filterable — objects/arrays never match.
  if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean")
    return false;
  const value = String(raw).toLowerCase();
  const wanted = (c.value ?? "").toLowerCase();
  switch (c.op) {
    case "eq":
      return value === wanted;
    case "ne":
      return value !== wanted;
    case "co":
      return value.includes(wanted);
    case "sw":
      return value.startsWith(wanted);
  }
}

/** Apply a parsed filter (clauses are ANDed, string compare is case-insensitive). */
export function applyFilter<T extends Record<string, unknown>>(
  items: T[],
  clauses: FilterClause[],
): T[] {
  return items.filter((item) => clauses.every((c) => matchesClause(item, c)));
}
