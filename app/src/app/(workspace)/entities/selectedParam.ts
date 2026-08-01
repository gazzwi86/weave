/** `?selected=` reads as "none" the same way an absent param does — an empty-string
 * value can't select a row that doesn't exist. Pure so it's unit-testable without
 * mounting the query-driven container.
 *
 * It lives in its own module rather than beside its caller in `page.tsx` for a
 * measured reason: importing `page.tsx` from a unit test pulls the whole 0%-covered
 * container into the coverage report, which took `pnpm crap` from "0 over threshold"
 * to three breaches (`EntitiesContainer` scored 552). A one-function module keeps the
 * param rule tested without dragging the container in behind it.
 */
export function initialSelectedId(params: URLSearchParams): string | null {
  const raw = params.get("selected");
  return raw === null || raw === "" ? null : raw;
}
