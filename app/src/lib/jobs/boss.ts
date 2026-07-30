/**
 * The in-process pg-boss worker (§7: the AI backends run on it — one container,
 * no second service). Queue state lives in Postgres (schema `pgboss`), so jobs
 * survive restarts; the worker itself is just this process subscribing.
 *
 * Handlers register through `registerJobHandler` from their own modules (ingest,
 * interviews, drift own their files — this module owns only the lifecycle), and
 * instrumentation.ts calls `startBoss()` once at boot. Without DATABASE_URL the
 * worker never starts, matching the degraded no-database story everywhere else.
 */
import { PgBoss } from "pg-boss";

type Handler = (data: object, jobId: string) => Promise<void>;

const globalForBoss = globalThis as {
  weaveBoss?: PgBoss;
  weaveBossHandlers?: Map<string, Handler>;
};

const handlers = (globalForBoss.weaveBossHandlers ??= new Map<string, Handler>());

/** Queue name → handler. Call at module scope; startBoss subscribes the lot. */
export function registerJobHandler(queue: string, handler: Handler): void {
  handlers.set(queue, handler);
}

export async function startBoss(): Promise<PgBoss | null> {
  const url = process.env.DATABASE_URL;
  if (url === undefined) return null;
  if (globalForBoss.weaveBoss !== undefined) return globalForBoss.weaveBoss;
  const boss = new PgBoss(url);
  boss.on("error", (error: Error) => {
    console.error("[jobs] pg-boss error:", error);
  });
  await boss.start();
  for (const [queue, handler] of handlers) {
    await boss.createQueue(queue);
    await boss.work(queue, async ([job]: { id: string; data: object }[]) => {
      await handler(job.data, job.id);
    });
  }
  globalForBoss.weaveBoss = boss;
  return boss;
}

/** Enqueue one job. Throws without a database — AI surfaces are gated upstream. */
export async function enqueue(queue: string, data: object): Promise<string> {
  const boss = await startBoss();
  if (boss === null) throw new Error("Background jobs need DATABASE_URL");
  const id = await boss.send(queue, data);
  if (id === null) throw new Error(`enqueue(${queue}) returned no job id`);
  return id;
}
