// @vitest-environment node
/**
 * `GET` needs no `ROUTE_PERMISSIONS` row (safe methods skip the check entirely —
 * `src/lib/api/handler.ts`'s `requirePermission`), so it is tested here against the
 * REAL `access.ts`. `POST`'s mint logic and its current 403 gap are covered in
 * `route.permission.test.ts`, which mocks `routePermission` — see that file's header
 * for why the split.
 */
import { describe, expect, it, vi } from "vitest";

import { expectProblem, jsonOf, req } from "@/lib/api/test-utils";
import type { AgentToken } from "@/lib/schemas/agent-tokens";

const listTokens = vi.hoisted(() => vi.fn());
const mintToken = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/tokens", () => ({ listTokens, mintToken }));

import { GET } from "./route";

describe("GET /api/v1/agent-tokens", () => {
  it("401s with no session", async () => {
    const body = await expectProblem(
      await GET(new Request("https://test.local/api/v1/agent-tokens")),
      401,
      "https://weave.dev/problems/unauthorized",
    );
    expect(body.status).toBe(401);
  });

  it("returns the caller's own tokens, never a hash", async () => {
    listTokens.mockResolvedValueOnce([
      {
        id: "t1",
        label: "CI bot",
        createdAt: "2026-01-01T00:00:00Z",
        lastUsedAt: null,
        revoked: false,
      },
    ]);
    const res = await GET(req("/api/v1/agent-tokens"));
    expect(res.status).toBe(200);
    const body = await jsonOf<AgentToken[]>(res);
    expect(body).toHaveLength(1);
    expect(listTokens).toHaveBeenCalledWith("gareth");
  });
});
