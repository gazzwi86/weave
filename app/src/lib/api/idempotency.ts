/**
 * Idempotency-Key replay cache (per-process — the mock stands in for a real
 * store). Same key on the same route → the stored response is replayed with an
 * `idempotency-replayed: true` header.
 *
 * ponytail: per-process Map, void the moment more than one container serves the
 * route — no shared storage. The endpoint table/OpenAPI spec advertises safe
 * retries as a contract guarantee with no such caveat; a client coded against
 * the spec will assume safe retries beyond what this mock actually provides.
 * Upgrade path: move to shared storage (Resources tier, TTL) before horizontal scale.
 */
const cache = new Map<string, { status: number; body: unknown }>();

export function idempotencyLookup(instance: string, key: string | null): Response | null {
  if (key === null) return null;
  const hit = cache.get(`${instance}:${key}`);
  if (!hit) return null;
  return Response.json(hit.body, {
    status: hit.status,
    headers: { "idempotency-replayed": "true" },
  });
}

export function idempotencyStore(
  instance: string,
  key: string | null,
  status: number,
  body: unknown,
): void {
  if (key !== null) cache.set(`${instance}:${key}`, { status, body });
}

/** Test hook: reset the replay cache. */
export function resetIdempotency(): void {
  cache.clear();
}
