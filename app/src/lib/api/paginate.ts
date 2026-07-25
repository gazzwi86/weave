import { PageQuerySchema } from "../schemas/common";

export class PaginationError extends Error {}

export interface Paginated<T> {
  items: T[];
  /** RFC 5988 Link header + X-Total-Count, ready to spread into a Response. */
  headers: Record<string, string>;
}

/**
 * RFC 5988 Link-header pagination: `?page=N&perPage=M` (1-based, default 20).
 * Emits rel="first|prev|next|last" links plus X-Total-Count.
 */
export function paginate<T>(items: T[], url: URL): Paginated<T> {
  const parsed = PageQuerySchema.safeParse({
    page: url.searchParams.get("page") ?? undefined,
    perPage: url.searchParams.get("perPage") ?? undefined,
  });
  if (!parsed.success) {
    throw new PaginationError("page must be >= 1 and perPage between 1 and 100");
  }
  const { page, perPage } = parsed.data;
  const lastPage = Math.max(1, Math.ceil(items.length / perPage));

  const link = (p: number, rel: string): string => {
    const u = new URL(url);
    u.searchParams.set("page", String(p));
    u.searchParams.set("perPage", String(perPage));
    return `<${u.pathname}${u.search}>; rel="${rel}"`;
  };
  const links = [link(1, "first"), link(lastPage, "last")];
  if (page > 1) links.push(link(page - 1, "prev"));
  if (page < lastPage) links.push(link(page + 1, "next"));

  return {
    items: items.slice((page - 1) * perPage, page * perPage),
    headers: { Link: links.join(", "), "X-Total-Count": String(items.length) },
  };
}
