import { FilterError } from "./filter";
import { PaginationError } from "./paginate";
import { problem } from "./problems";

/** Map thrown lib errors onto the RFC 9457 catalogue. */
export function apiError(e: unknown, instance: string): Response {
  if (e instanceof FilterError) {
    return problem("invalidFilter", { detail: e.message, instance });
  }
  if (e instanceof PaginationError) {
    return problem("invalidPagination", { detail: e.message, instance });
  }
  return problem("internal", {
    detail: e instanceof Error ? e.message : "Unexpected error",
    instance,
  });
}
