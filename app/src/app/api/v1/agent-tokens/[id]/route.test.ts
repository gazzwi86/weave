// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, ctx, expectProblem, req } from "@/lib/api/test-utils";

const revokeToken = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/tokens", () => ({ revokeToken }));

vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string) => (method === "GET" ? null : "graph:read"),
  };
});

import { DELETE } from "./route";

const del = (id: string) =>
  DELETE(
    req(`/api/v1/agent-tokens/${id}`, {
      method: "DELETE",
      headers: asRole("contributor"),
    }),
    ctx({ id }),
  );

describe("DELETE /api/v1/agent-tokens/{id} (ROUTE_PERMISSIONS row assumed present)", () => {
  it("401s with no session", async () => {
    const body = await expectProblem(
      await DELETE(
        new Request("https://test.local/api/v1/agent-tokens/t1", { method: "DELETE" }),
        ctx({ id: "t1" }),
      ),
      401,
      "https://weave.dev/problems/unauthorized",
    );
    expect(body.status).toBe(401);
  });

  it("204s and revokes scoped to the caller's own tokens", async () => {
    revokeToken.mockResolvedValueOnce(true);
    const res = await del("t1");
    expect(res.status).toBe(204);
    expect(revokeToken).toHaveBeenCalledWith("gareth", "t1");
  });

  it("404s an id that is not the caller's own (never a 403 — no probing another member's tokens)", async () => {
    revokeToken.mockResolvedValueOnce(false);
    const body = await expectProblem(
      await del("someone-elses"),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.status).toBe(404);
  });
});
