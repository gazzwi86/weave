"use client";

import { useQuery } from "@tanstack/react-query";

import type { GraphNode } from "../schemas/graph";

import { api, type ApiResult } from "./client";

/**
 * Example TanStack Query hook against the BFF list endpoint.
 *
 *   const { data } = useEntities('kind eq "task"');
 *   data?.data      → GraphNode[] (one page)
 *   data?.links.next → URL of the next page, if any
 */
export function useEntities(filter?: string, page = 1, perPage = 20) {
  const params = new URLSearchParams({ page: String(page), perPage: String(perPage) });
  if (filter !== undefined && filter !== "") params.set("filter", filter);
  return useQuery<ApiResult<GraphNode[]>>({
    queryKey: ["entities", filter ?? "", page, perPage],
    queryFn: () => api<GraphNode[]>(`/api/v1/entities?${params.toString()}`),
  });
}
