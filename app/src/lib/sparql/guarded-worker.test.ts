// @vitest-environment node
/**
 * The worker-manager logic (spawn, reply routing, timeout kill, respawn) against a
 * FAKE forked child, so it is covered in the no-database unit run — the real fork
 * is exercised by guarded.test.ts's DB-gated cases. What this pins: the timeout
 * SIGKILLs, a late reply to a dead id is ignored, and the next call respawns.
 */
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

interface FakeChild extends EventEmitter {
  send: ReturnType<typeof vi.fn>;
  kill: ReturnType<typeof vi.fn>;
}

const children: FakeChild[] = [];

vi.mock("node:child_process", () => ({
  fork: vi.fn(() => {
    const child = new EventEmitter() as FakeChild;
    child.send = vi.fn();
    child.kill = vi.fn(() => child.emit("exit"));
    children.push(child);
    queueMicrotask(() => child.emit("message", { ready: true }));
    return child;
  }),
}));

import { guardedQuery, QueryTimeoutError, resetWorker } from "./guarded";

const latest = (): FakeChild => children[children.length - 1];

describe("guarded worker manager (fake fork)", () => {
  afterEach(() => {
    resetWorker();
    children.length = 0;
    vi.unstubAllEnvs();
  });

  it("routes a reply to its own request id", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://fake");
    const pending = guardedQuery("ASK { ?s ?p ?o }", "ASK");
    await vi.waitFor(() => {
      expect(latest().send).toHaveBeenCalled();
    });
    const { id } = latest().send.mock.calls[0][0] as { id: number };
    latest().emit("message", { id: id + 99, ok: true }); // someone else's — ignored
    latest().emit("message", {
      id,
      ok: true,
      response: { form: "ASK", tookMs: 1, boolean: true, truncated: false },
    });
    await expect(pending).resolves.toMatchObject({ boolean: true });
  });

  it("kills on timeout and spawns a fresh child for the next query", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://fake");
    vi.stubEnv("SPARQL_TIME_BUDGET_MS", "30");
    const pending = guardedQuery("ASK { ?s ?p ?o }", "ASK");
    await expect(pending).rejects.toThrow(QueryTimeoutError);
    expect(latest().kill).toHaveBeenCalledWith("SIGKILL");
    const before = children.length;

    vi.stubEnv("SPARQL_TIME_BUDGET_MS", "5000"); // generous again for the retry
    const next = guardedQuery("ASK { ?s ?p ?o }", "ASK");
    await vi.waitFor(() => {
      expect(children).toHaveLength(before + 1);
      expect(latest().send).toHaveBeenCalled();
    });
    const { id } = latest().send.mock.calls[0][0] as { id: number };
    latest().emit("message", {
      id,
      ok: true,
      response: { form: "ASK", tookMs: 1, boolean: false, truncated: false },
    });
    await expect(next).resolves.toMatchObject({ boolean: false });
  });

  it("surfaces a worker error as a rejection", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://fake");
    const pending = guardedQuery("ASK { ?s ?p ?o }", "ASK");
    await vi.waitFor(() => {
      expect(latest().send).toHaveBeenCalled();
    });
    const { id } = latest().send.mock.calls[0][0] as { id: number };
    latest().emit("message", { id, ok: false, error: "parse error at 1:1" });
    await expect(pending).rejects.toThrow("parse error at 1:1");
  });
});
