/**
 * Next runs `register()` once per server instance, before the first request.
 *
 * The only thing wired here is the Postgres -> oxigraph projection: the store is
 * in-memory, so every process start is a cold start and has to load it. It is a
 * derived cache, so a failure is logged and the app serves on (see sparql/sync.ts).
 */
export async function register(): Promise<void> {
  // pg and oxigraph are Node-only; the edge runtime has neither.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { projectBoot } = await import("./lib/sparql/sync");
  await projectBoot();
}
