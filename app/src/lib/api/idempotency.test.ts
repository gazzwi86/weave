// @vitest-environment node
/**
 * DB-free unit tests for Idempotency-Key replay — 0% before this file, nothing
 * exercises the real implementation (route tests never send an Idempotency-Key).
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import { idempotencyLookup, idempotencyStore, resetIdempotency } from "./idempotency";

describe("idempotencyLookup", () => {
  it("returns null without ever querying when no key was supplied", async () => {
    const query = vi.fn();
    const x = { query } as unknown as Executor;
    await expect(idempotencyLookup("/api/v1/proposals", null, x)).resolves.toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("returns null on a miss", async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [] });
    const x = { query } as unknown as Executor;
    await expect(idempotencyLookup("/api/v1/proposals", "key-1", x)).resolves.toBeNull();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("SELECT status, body"), [
      "/api/v1/proposals",
      "key-1",
    ]);
  });

  it("replays the stored response with the replay header on a hit", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ status: 201, body: { id: "p1" } }] });
    const x = { query } as unknown as Executor;
    const res = await idempotencyLookup("/api/v1/proposals", "key-1", x);
    expect(res).not.toBeNull();
    expect(res?.status).toBe(201);
    expect(res?.headers.get("idempotency-replayed")).toBe("true");
    await expect(res?.json()).resolves.toEqual({ id: "p1" });
  });
});

describe("idempotencyStore", () => {
  it("does nothing without a key", async () => {
    const query = vi.fn();
    const x = { query } as unknown as Executor;
    await idempotencyStore("/api/v1/proposals", null, 201, { id: "p1" }, x);
    expect(query).not.toHaveBeenCalled();
  });

  it("inserts the stored response, JSON-encoding the body", async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [] });
    const x = { query } as unknown as Executor;
    await idempotencyStore("/api/v1/proposals", "key-1", 201, { id: "p1" }, x);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO idempotency_replay"),
      ["/api/v1/proposals", "key-1", 201, JSON.stringify({ id: "p1" })],
    );
  });
});

describe("resetIdempotency", () => {
  it("deletes every stored replay", async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [] });
    const x = { query } as unknown as Executor;
    await resetIdempotency(x);
    expect(query).toHaveBeenCalledWith("DELETE FROM idempotency_replay");
  });
});
