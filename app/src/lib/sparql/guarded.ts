/**
 * The guarded read-only SPARQL path — what generated (NL→SPARQL) and MCP queries
 * run on. Two layers, per the 2026-07-30 decision:
 *
 *   1. Static checks (`checkQuery`): the read-form allowlist store.ts already has,
 *      plus an explicit SERVICE refusal. oxigraph's WASM build cannot execute
 *      SERVICE today ("service not supported"), so this is defence in depth with a
 *      clear error rather than the only wall.
 *   2. A killable executor: the query runs in a forked child
 *      (`workers/sparql-worker.mjs`); past the time budget the child is
 *      SIGKILLed — the only way to stop oxigraph's synchronous WASM mid-join.
 *
 * The child is lazily spawned and kept warm between queries (the memory cost is
 * paid only once a generated query has actually run). Without DATABASE_URL —
 * unit tests, keyless demos — execution falls back to the in-process store.
 */
import { type ChildProcess, fork } from "node:child_process";
import path from "node:path";

import type { QueryForm, QueryResponse } from "@/lib/schemas/query";

import { serializeResult } from "./serialize";
import { assertWithinLimits, isReadOnlyQuery, query, queryForm } from "./store";

/** Read per call so tests (and operators) can change it without a reload. */
export const timeBudgetMs = (): number =>
  Number(process.env.SPARQL_TIME_BUDGET_MS ?? 5000);

/** Strings and IRIs removed, so a literal containing the word SERVICE cannot trip it. */
function stripTokens(sparql: string): string {
  let out = "";
  let quote: string | null = null;
  for (let i = 0; i < sparql.length; i += 1) {
    const ch = sparql[i];
    if (quote !== null) {
      if (ch === "\\") i += 1;
      else if (ch === quote || (quote === "<" && ch === ">")) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "<") {
      quote = ch === "<" ? "<" : ch;
      continue;
    }
    out += ch;
  }
  return out;
}

export type QueryCheck = { ok: true; form: QueryForm } | { ok: false; detail: string };

/** The static gate in front of execution. */
export function checkQuery(sparql: string): QueryCheck {
  if (!isReadOnlyQuery(sparql)) {
    const form = queryForm(sparql);
    return {
      ok: false,
      detail: `Only SELECT, ASK, CONSTRUCT and DESCRIBE run here — got '${form === "" ? "nothing" : form}'. Writes go through the proposal grammar.`,
    };
  }
  if (/\bSERVICE\b/i.test(stripTokens(sparql))) {
    return {
      ok: false,
      detail: "SERVICE (federated query) is not allowed on this path.",
    };
  }
  /*
   * The structural cost cap has to run HERE, not only inside `query()`.
   * `query()` applies it, but the production path never calls `query()`: with a
   * DATABASE_URL set, `guardedQuery` forks the worker, and the worker calls
   * oxigraph's `store.query` directly. So before 2026-08-05 the caps §11.2
   * claims were enforced ran on the no-database path alone, which is to say in
   * unit tests and nowhere else. The time budget still bounded the damage, but
   * a control only the tests exercise is the exact shape §11 exists to catch.
   */
  try {
    assertWithinLimits(sparql);
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true, form: queryForm(sparql) as QueryForm };
}

export class QueryTimeoutError extends Error {
  constructor() {
    super(`Query exceeded its ${String(timeBudgetMs())}ms time budget — narrow it.`);
    this.name = "QueryTimeoutError";
  }
}

interface WorkerReply {
  id: number;
  ok: boolean;
  response?: QueryResponse;
  error?: string;
}

let child: ChildProcess | null = null;
let ready: Promise<void> | null = null;
let nextId = 0;

function spawnWorker(): ChildProcess {
  // Turbopack tries to resolve this path as a module import at build time and
  // cannot (the child is traced into the image, not bundled); next.config.ts's
  // turbopack.ignoreIssue suppresses exactly that one issue.
  const spawned = fork(path.join(process.cwd(), "workers", "sparql-worker.mjs"), {
    env: process.env,
  });
  ready = new Promise((resolve) => {
    spawned.once("message", () => {
      resolve();
    });
  });
  spawned.on("exit", () => {
    if (child === spawned) child = null;
  });
  return spawned;
}

function killWorker(): void {
  child?.kill("SIGKILL");
  child = null;
  ready = null;
}

async function runInWorker(sparql: string, form: QueryForm): Promise<QueryResponse> {
  child ??= spawnWorker();
  const worker = child;
  await ready;
  nextId += 1;
  const id = nextId;
  return new Promise<QueryResponse>((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.off("message", onMessage);
      killWorker();
      reject(new QueryTimeoutError());
    }, timeBudgetMs());
    const onMessage = (raw: unknown): void => {
      const msg = raw as WorkerReply;
      if (msg.id !== id) return;
      clearTimeout(timer);
      worker.off("message", onMessage);
      if (msg.ok && msg.response !== undefined) resolve(msg.response);
      else reject(new Error(msg.error ?? "query worker failed"));
    };
    worker.on("message", onMessage);
    worker.send({ id, sparql, form });
  });
}

/**
 * Runs a checked query and returns the wire shape. Callers should `checkQuery`
 * first for a 400-with-detail; this throws on anything the check missed.
 */
export async function guardedQuery(
  sparql: string,
  form: QueryForm,
): Promise<QueryResponse> {
  if (process.env.DATABASE_URL === undefined) {
    const started = Date.now();
    return serializeResult(form, query(sparql), Date.now() - started);
  }
  return runInWorker(sparql, form);
}

/** Test-only. */
export function resetWorker(): void {
  killWorker();
}
