// @vitest-environment node
/**
 * HTTP + auth: a real SDK `Client` over `StreamableHTTPClientTransport`, pointed at
 * the route handler directly through a custom `fetch` — no server process (the
 * coordinator's binding decision). `resolveToken` is mocked so this stays DB-free;
 * `db/pool.ts`'s `getPool()` is never called because `resolveToken`'s real
 * implementation is swapped out entirely.
 */
import { describe, expect, it, vi } from "vitest";

import { PUBLISHED_TOOLS } from "@/lib/tools/registry";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const resolveToken = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/tokens", () => ({ resolveToken }));

// `buildMcpServer`'s default `x = getPool()` (src/lib/mcp/tools.ts) would throw with
// no DATABASE_URL the moment the server is built — these tests only exercise
// transport-level auth/listing, never a tool call, so a dummy pool is enough.
vi.mock("@/lib/db/pool", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/pool")>();
  return { ...actual, getPool: () => ({}) };
});

const { POST } = await import("./route");

const fetchViaRoute = (url: string | URL, init?: RequestInit): Promise<Response> =>
  POST(new Request(url, init));

async function connect(token?: string) {
  const requestInit =
    token === undefined ? {} : { headers: { authorization: `Bearer ${token}` } };
  const transport = new StreamableHTTPClientTransport(
    new URL("https://test.local/api/mcp"),
    { fetch: fetchViaRoute, requestInit },
  );
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

describe("POST /api/mcp — auth", () => {
  it("401s with no bearer token", async () => {
    await expect(connect()).rejects.toThrow();
  });

  it("401s a malformed token", async () => {
    resolveToken.mockResolvedValueOnce(null);
    await expect(connect("not-a-real-token")).rejects.toThrow();
  });

  it("401s a revoked token (resolveToken's own WHERE excludes it, returns null)", async () => {
    resolveToken.mockResolvedValueOnce(null);
    await expect(connect("wvat_revoked")).rejects.toThrow();
  });

  it("initializes over HTTP with a valid token", async () => {
    resolveToken.mockResolvedValueOnce({
      userId: "u1",
      role: "reader",
      tokenId: "t1",
      label: "l",
    });
    const client = await connect("wvat_valid");
    const { tools } = await client.listTools();
    // Derived from `PUBLISHED_TOOLS`, not hardcoded. A bare count here made every
    // phase that adds a tool edit the same line, and three of them collided on
    // it in one day. What this test is actually for is that the HTTP surface
    // serves the published set, so that is what it asserts — the SET's contents
    // are pinned by name in src/lib/mcp/tools.test.ts, which is the contract.
    expect(tools.map((t) => t.name).toSorted((a, b) => a.localeCompare(b))).toEqual(
      [...PUBLISHED_TOOLS].toSorted((a, b) => a.localeCompare(b)),
    );
  });
});
