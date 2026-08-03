// @vitest-environment node
/**
 * POST /api/v1/interviews/sessions — engine.ts and the store are mocked (they have
 * their own DB-gated tests in src/lib/interviews/engine.test.ts and
 * src/lib/store/interviews.test.ts); this file is the route's own job: validation,
 * permission, and shaping the response.
 *
 * `routePermission` is mocked to grant `interview:run` for this route's exact path,
 * the same reason and pattern as
 * src/app/api/v1/proposals/[id]/changes/[seq]/route.test.ts: this route is not yet in
 * src/lib/auth/access.ts's ROUTE_PERMISSIONS table (outside this task's edit scope —
 * see .notes-interviews.md for the row to add), so unmodified it 403s every caller.
 */
import { describe, expect, it, vi } from "vitest";

import { ModelUnavailableError, NoModelKeyError } from "@/lib/ai/complete";
import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { SessionCreated } from "@/lib/schemas/interviews";

vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string, pathname: string) =>
      method === "POST" && pathname === "/api/v1/interviews/sessions"
        ? "interview:run"
        : actual.routePermission(method, pathname),
  };
});

vi.mock("@/lib/db/pool", () => ({ getPool: () => ({}) }));

const openingTurn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/interviews/engine", () => ({ openingTurn }));

const createSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/interviews", () => ({ createSession }));

import { POST } from "./route";

const AS_CONTRIBUTOR = asRole("contributor");
const post = (body: unknown, headers = AS_CONTRIBUTOR) =>
  POST(jsonReq("/api/v1/interviews/sessions", "POST", body, headers));

describe("POST /api/v1/interviews/sessions", () => {
  it("creates a session and its opening turn, 201", async () => {
    createSession.mockResolvedValueOnce({
      id: "s1",
      topic: "Menu pricing",
      technique: "laddering",
      subject: "Ilse Beek",
      createdBy: "Gareth Williams",
      status: "in_progress",
      proposalId: null,
    });
    openingTurn.mockResolvedValueOnce({
      id: "u1",
      ref: "b1",
      speaker: "ai",
      text: "What sets a price?",
    });

    const res = await post({
      topic: "Menu pricing",
      technique: "laddering",
      subject: "Ilse Beek",
    });
    expect(res.status).toBe(201);
    const body = await jsonOf<SessionCreated>(res);
    expect(body).toMatchObject({
      id: "s1",
      technique: "laddering",
      experimental: false,
      status: "in_progress",
      opening: { who: "ai", text: "What sets a price?" },
    });
    expect(createSession).toHaveBeenCalledWith(
      {},
      {
        topic: "Menu pricing",
        technique: "laddering",
        subject: "Ilse Beek",
        createdBy: "Gareth Williams",
      },
    );
  });

  it("flags an experimental technique in the response", async () => {
    createSession.mockResolvedValueOnce({
      id: "s2",
      topic: "Onboarding",
      technique: "card-sort",
      subject: "Ilse Beek",
      createdBy: "Gareth Williams",
      status: "in_progress",
      proposalId: null,
    });
    openingTurn.mockResolvedValueOnce({
      id: "u1",
      ref: "b1",
      speaker: "ai",
      text: "Sort these.",
    });
    const body = await jsonOf<SessionCreated>(
      await post({ topic: "Onboarding", technique: "card-sort", subject: "Ilse Beek" }),
    );
    expect(body.experimental).toBe(true);
  });

  it("400 problem+json on a missing field", async () => {
    const body = await expectProblem(
      await post({ topic: "", technique: "laddering", subject: "Ilse Beek" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.some((e) => e.path.includes("topic"))).toBe(true);
  });

  it("400 problem+json on an unknown technique", async () => {
    const body = await expectProblem(
      await post({ topic: "Menu pricing", technique: "astrology", subject: "Ilse Beek" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.some((e) => e.path.includes("technique"))).toBe(true);
  });

  it("a Reader may not start an interview", async () => {
    const body = await expectProblem(
      await post(
        { topic: "Menu pricing", technique: "laddering", subject: "Ilse Beek" },
        asRole("reader"),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("interview:run");
  });

  it("no model key → 400 connect-key problem, not a 500 (§7 degraded state)", async () => {
    createSession.mockResolvedValueOnce({
      id: "s2",
      topic: "T",
      technique: "laddering",
      subject: "S",
      createdBy: "C",
      status: "in_progress",
      proposalId: null,
    });
    openingTurn.mockRejectedValueOnce(new NoModelKeyError());
    const body = await expectProblem(
      await post({ topic: "T", technique: "laddering", subject: "S" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("connect a key");
  });

  it("answers a wrong-tier/model config problem with a 4xx, not a 500", async () => {
    createSession.mockResolvedValueOnce({
      id: "s3",
      topic: "T",
      technique: "laddering",
      subject: "S",
      createdBy: "C",
      status: "in_progress",
      proposalId: null,
    });
    openingTurn.mockRejectedValueOnce(
      new ModelUnavailableError("No connected provider offers 'claude-haiku-4-5'."),
    );
    const body = await expectProblem(
      await post({ topic: "T", technique: "laddering", subject: "S" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("No connected provider offers");
  });
});
