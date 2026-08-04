// @vitest-environment node
/**
 * POST /api/v1/interviews/sessions/\{id\}/utterances — SSE. Not run through
 * `withChaos` (see route.ts's own doc), so the session/permission checks run
 * explicitly and are asserted directly rather than via a `routePermission` mock.
 */
import { describe, expect, it, vi } from "vitest";

import {
  anonReq,
  asRole,
  ctx,
  expectProblem,
  jsonReq,
  sseEvents,
} from "@/lib/api/test-utils";
import { NoModelKeyError } from "@/lib/ai/complete";

// See src/app/api/v1/proposals/[id]/changes/[seq]/route.test.ts's own doc: this
// route is not yet in src/lib/auth/access.ts's ROUTE_PERMISSIONS table (outside this
// task's edit scope — .notes-interviews.md), so unmodified it 403s every caller.
vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string, pathname: string) =>
      method === "POST" &&
      /^\/api\/v1\/interviews\/sessions\/[^/]+\/utterances$/.test(pathname)
        ? "interview:run"
        : actual.routePermission(method, pathname),
  };
});

vi.mock("@/lib/db/pool", () => ({ getPool: () => ({}) }));

const checkpointIfDue = vi.hoisted(() => vi.fn());
const replyTurn = vi.hoisted(() => vi.fn());
const toInterviewClaim = vi.hoisted(() => vi.fn((c: { id: string }) => ({ id: c.id })));
vi.mock("@/lib/interviews/engine", () => ({
  checkpointIfDue,
  replyTurn,
  toInterviewClaim,
}));

const appendUtterance = vi.hoisted(() => vi.fn());
const claimsForSession = vi.hoisted(() => vi.fn());
const getSessionMeta = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/interviews", () => ({
  appendUtterance,
  claimsForSession,
  getSessionMeta,
}));

import { POST } from "./route";

const AS_CONTRIBUTOR = asRole("contributor");
const post = (body: unknown, path = "/api/v1/interviews/sessions/s1/utterances") =>
  POST(jsonReq(path, "POST", body, AS_CONTRIBUTOR), ctx({ id: "s1" }));

describe("POST /api/v1/interviews/sessions/{id}/utterances", () => {
  it("stores the SME turn, then streams the AI's reply", async () => {
    getSessionMeta.mockResolvedValueOnce({ id: "s1" });
    appendUtterance.mockResolvedValueOnce({
      id: "u2",
      ref: "b2",
      speaker: "sme",
      text: "hi",
    });
    checkpointIfDue.mockResolvedValueOnce([]);
    replyTurn.mockResolvedValueOnce({
      id: "u3",
      ref: "b3",
      speaker: "ai",
      text: "Go on.",
    });

    const res = await post({ text: "hi" });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = await sseEvents(res);
    expect(events).toEqual([{ event: "reply", data: { who: "ai", text: "Go on." } }]);
    expect(appendUtterance).toHaveBeenCalledWith({}, "s1", "sme", "hi");
  });

  it("emits a claims event first when a checkpoint distilled something", async () => {
    getSessionMeta.mockResolvedValueOnce({ id: "s1" });
    appendUtterance.mockResolvedValueOnce({
      id: "u2",
      ref: "b2",
      speaker: "sme",
      text: "hi",
    });
    checkpointIfDue.mockResolvedValueOnce([{ id: "c1", sentence: "x", confidence: 0.9 }]);
    claimsForSession.mockResolvedValueOnce([{ id: "c1" }, { id: "c2" }]);
    replyTurn.mockResolvedValueOnce({
      id: "u3",
      ref: "b3",
      speaker: "ai",
      text: "Go on.",
    });

    const events = await sseEvents(await post({ text: "hi" }));
    expect(events[0]).toEqual({ event: "claims", data: [{ id: "c1" }] });
    expect(events[1].event).toBe("reply");
  });

  it("streams the reply token by token, thinking kept out of the text", async () => {
    getSessionMeta.mockResolvedValueOnce({ id: "s1" });
    appendUtterance.mockResolvedValueOnce({
      id: "u2",
      ref: "b2",
      speaker: "sme",
      text: "hi",
    });
    checkpointIfDue.mockResolvedValueOnce([]);
    // The engine hands the route an onChunk AND an onTool; a real
    // streamComplete drives both.
    replyTurn.mockImplementationOnce(
      (
        _x: unknown,
        _id: string,
        _principal: unknown,
        onChunk: (c: unknown) => void,
        onTool: (a: unknown) => void,
      ) => {
        onTool({ name: "search", phase: "call", detail: "query: refund" });
        onTool({ name: "search", phase: "result" });
        onChunk({ kind: "reasoning", text: "let me think" });
        onChunk({ kind: "text", text: "Go " });
        onChunk({ kind: "text", text: "on." });
        return Promise.resolve({ id: "u3", ref: "b3", speaker: "ai", text: "Go on." });
      },
    );

    const events = await sseEvents(await post({ text: "hi" }));

    expect(events).toEqual([
      // The probe reads the graph mid-turn now, and that stretch emits no
      // tokens — so it gets its own events rather than reading as a stall.
      { event: "tool", data: { name: "search", phase: "call", detail: "query: refund" } },
      { event: "tool", data: { name: "search", phase: "result" } },
      { event: "token", data: { kind: "reasoning", text: "let me think" } },
      { event: "token", data: { kind: "text", text: "Go " } },
      { event: "token", data: { kind: "text", text: "on." } },
      { event: "reply", data: { who: "ai", text: "Go on." } },
    ]);
  });

  it("404 problem+json for an unknown session", async () => {
    getSessionMeta.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await post({ text: "hi" }),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("s1");
  });

  it("400 problem+json for an empty utterance", async () => {
    getSessionMeta.mockResolvedValueOnce({ id: "s1" });
    const body = await expectProblem(
      await post({ text: "" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.some((e) => e.path.includes("text"))).toBe(true);
  });

  it("marks a config-family failure recoverable, matching /ask's error event", async () => {
    getSessionMeta.mockResolvedValueOnce({ id: "s1" });
    appendUtterance.mockResolvedValueOnce({
      id: "u2",
      ref: "b2",
      speaker: "sme",
      text: "hi",
    });
    checkpointIfDue.mockResolvedValueOnce([]);
    replyTurn.mockRejectedValueOnce(new NoModelKeyError());

    const events = await sseEvents(await post({ text: "hi" }));
    const last = events.at(-1);
    expect(last?.event).toBe("error");
    expect(last?.data).toMatchObject({ recoverable: true });
  });

  it("401 with no session", async () => {
    const res = await POST(
      anonReq("/api/v1/interviews/sessions/s1/utterances", {
        method: "POST",
        body: JSON.stringify({ text: "hi" }),
        headers: { "content-type": "application/json" },
      }),
      ctx({ id: "s1" }),
    );
    const body = await expectProblem(res, 401, "https://weave.dev/problems/unauthorized");
    expect(body.status).toBe(401);
  });
});
