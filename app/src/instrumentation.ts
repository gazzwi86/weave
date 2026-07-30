/**
 * Next runs `register()` once per server instance, before the first request.
 *
 * The only thing wired here is the Postgres -> oxigraph projection: the store is
 * in-memory, so every process start is a cold start and has to load it. It is a
 * derived cache, so a failure is logged and the app serves on (see sparql/sync.ts).
 */
export async function register(): Promise<void> {
  // Boot-time refusal, not first-request: betterAuth() is built lazily, so a bad
  // secret would otherwise surface as a 500 on someone's sign-in with no start-up
  // signal. Before the runtime check — an unsafe secret is unsafe on any runtime.
  const { assertAuthSecret } = await import("./lib/auth/secret");
  assertAuthSecret();

  // pg and oxigraph are Node-only; the edge runtime has neither.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { projectBoot } = await import("./lib/sparql/sync");
  await projectBoot();

  // The in-process pg-boss worker (§7). Handler modules register themselves on
  // import; a failure only logs — the web surface must serve without the worker.
  try {
    const [{ startBoss }] = await Promise.all([
      import("./lib/jobs/boss"),
      import("./lib/jobs/handlers"),
    ]);
    await startBoss();
  } catch (error) {
    console.error("[jobs] worker failed to start:", error);
  }
}
