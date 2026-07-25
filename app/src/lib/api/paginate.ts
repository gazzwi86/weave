import { PageQuerySchema } from "../schemas/common";

export class PaginationError extends Error {}

export interface PageRequest {
  page: number;
  perPage: number;
  /** LIMIT/OFFSET window, handed straight to `queryPage`. */
  limit: number;
  offset: number;
}

/**
 * RFC 5988 Link-header pagination: `?page=N&perPage=M` (1-based, default 20).
 *
 * Split in two halves because the total comes from the SAME query as the rows
 * (`COUNT(*) OVER()`, .SPEC.md §4): the window has to be known BEFORE the query and
 * the links only AFTER it, so there is no seam where a count from somewhere else
 * could get in.
 */
export function pageRequest(url: URL): PageRequest {
  const parsed = PageQuerySchema.safeParse({
    page: url.searchParams.get("page") ?? undefined,
    perPage: url.searchParams.get("perPage") ?? undefined,
  });
  if (!parsed.success) {
    throw new PaginationError("page must be >= 1 and perPage between 1 and 100");
  }
  const { page, perPage } = parsed.data;
  return { page, perPage, limit: perPage, offset: (page - 1) * perPage };
}

/** Emits rel="first|prev|next|last" plus X-Total-Count for a fetched window. */
export function pageHeaders(
  url: URL,
  { page, perPage }: PageRequest,
  total: number,
): Record<string, string> {
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const link = (p: number, rel: string): string => {
    const u = new URL(url);
    u.searchParams.set("page", String(p));
    u.searchParams.set("perPage", String(perPage));
    return `<${u.pathname}${u.search}>; rel="${rel}"`;
  };
  const links = [link(1, "first"), link(lastPage, "last")];
  if (page > 1) links.push(link(page - 1, "prev"));
  if (page < lastPage) links.push(link(page + 1, "next"));
  return { Link: links.join(", "), "X-Total-Count": String(total) };
}
