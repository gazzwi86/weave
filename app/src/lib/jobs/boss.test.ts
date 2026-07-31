// @vitest-environment node
/**
 * DB-free unit tests for the pg-boss lifecycle wrapper — 0%/12% before this file.
 * Only the no-DATABASE_URL degraded path is safe to exercise without a real
 * Postgres: `startBoss()` returning null, and `enqueue` refusing to silently
 * pretend a job was queued.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { enqueue, registerJobHandler, startBoss } from "./boss";

const ORIGINAL_URL = process.env.DATABASE_URL;

beforeEach(() => {
  delete process.env.DATABASE_URL;
});

afterEach(() => {
  if (ORIGINAL_URL === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = ORIGINAL_URL;
});

describe("startBoss", () => {
  it("returns null without DATABASE_URL — the degraded no-database story", async () => {
    await expect(startBoss()).resolves.toBeNull();
  });
});

describe("enqueue", () => {
  it("throws rather than pretending a job was queued when there is no database", async () => {
    await expect(enqueue("insights.suggest", { runId: "r1" })).rejects.toThrow(
      "Background jobs need DATABASE_URL",
    );
  });
});

describe("registerJobHandler", () => {
  it("accepts a handler registration without throwing", () => {
    expect(() => registerJobHandler("insights.suggest", async () => {})).not.toThrow();
  });
});
