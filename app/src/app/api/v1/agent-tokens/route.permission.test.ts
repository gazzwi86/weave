// @vitest-environment node
/**
 * `POST`/`DELETE /api/v1/agent-tokens*` need a `graph:read` `ROUTE_PERMISSIONS` row
 * in `src/lib/auth/access.ts` (owned by this task's caller, not this stream — see
 * `app/.notes-mcp.md`). Split from `route.test.ts` into its own file because it
 * needs two DIFFERENT views of `access.ts` — the real, unmodified matrix (to prove
 * today's 403 gap) and a mocked `routePermission` (to exercise the mint logic as it
 * will behave once that row lands) — and mixing both in one file via
 * `vi.doMock`/`vi.resetModules` proved fragile against Vitest's module cache.
 */
import { describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { MintedAgentToken } from "@/lib/schemas/agent-tokens";

const mintToken = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/tokens", () => ({ listTokens: vi.fn(), mintToken }));

vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string) => (method === "GET" ? null : "graph:read"),
  };
});

import { POST } from "./route";

describe("POST /api/v1/agent-tokens (ROUTE_PERMISSIONS row assumed present)", () => {
  it("mints a token for the calling member, returning the plaintext once", async () => {
    mintToken.mockResolvedValueOnce({ id: "t1", label: "My laptop", token: "wvat_abc" });
    const res = await POST(
      jsonReq(
        "/api/v1/agent-tokens",
        "POST",
        { label: "My laptop" },
        asRole("contributor"),
      ),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<MintedAgentToken>(res);
    expect(body.token).toBe("wvat_abc");
    expect(mintToken).toHaveBeenCalledWith("gareth", "contributor", "My laptop");
  });

  it("rejects an empty label before minting", async () => {
    mintToken.mockClear();
    await expectProblem(
      await POST(jsonReq("/api/v1/agent-tokens", "POST", { label: "" }, asRole("owner"))),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(mintToken).not.toHaveBeenCalled();
  });
});
