import { expect, test } from "@playwright/test";

import { ACCOUNTS, sessionCookies } from "../personas";

/*
 * The §7 BYO-key degraded state, live: this stack has no model key connected
 * (no ANTHROPIC_API_KEY in compose, no api_key_enc in the seed), so every
 * model-backed surface must refuse HONESTLY — a 400 problem the UI renders as
 * ConnectKeyNotice, a terminal `error` event on the streaming routes, or a
 * stored "failed" status — never a hang or a bare 500.
 * The happy paths of these same surfaces are model-dependent and therefore live
 * in prompts/evals (run by a human with a key), not here: e2e asserts only what
 * is deterministic without a model.
 *
 * If a key ever IS connected in the e2e environment, the assertions below fail —
 * which is correct: they exist to pin the degraded state, and a seeded key
 * would mean the suite is no longer testing it.
 */
test.use({
  storageState: { cookies: [...sessionCookies(ACCOUNTS.architect.email)], origins: [] },
});

const CONNECT = /connect a key/;

test("Ask without a key ends its stream on a recoverable connect-key error", async ({
  request,
}) => {
  // /ask streams (text/event-stream), so the degraded state can no longer be a
  // 400 — the stream is already open when the routing failure surfaces. It is
  // the TERMINAL event instead, flagged recoverable so the UI still renders
  // ConnectKeyNotice rather than a crash.
  const res = await request.post("/api/v1/ask", {
    data: { question: "Which systems have no owner?" },
  });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/event-stream");
  const body = await res.text();
  const last = body
    .split("\n\n")
    .filter((block) => block.includes("event: "))
    .at(-1);
  expect(last).toContain("event: error");
  expect(last).toMatch(CONNECT);
  expect(last).toContain('"recoverable":true');
  expect(body).not.toContain("event: result");
});

test("an interview session without a key answers 400, never a 500", async ({
  request,
}) => {
  const res = await request.post("/api/v1/interviews/sessions", {
    data: { topic: "Menu pricing", technique: "laddering", subject: "Ilse Beek" },
  });
  expect(res.status()).toBe(400);
  const body = (await res.json()) as { detail?: string };
  expect(body.detail).toMatch(CONNECT);
});

test("an uploaded document lands, then extraction fails honestly", async ({
  request,
}) => {
  const upload = await request.post("/api/v1/ingest/documents", {
    data: { filename: "e2e-degraded.md", text: "# Note\n\nBellbird owns a grinder." },
  });
  expect(upload.status()).toBe(201);
  const location = upload.headers().location;
  expect(location).toBeTruthy();
  const id = location.split("/").at(-1);

  // The pg-boss job runs in-process; poll until it reaches a terminal status.
  let doc: { status: string; error: string | null } | undefined;
  await expect
    .poll(
      async () => {
        const list = await request.get("/api/v1/ingest/documents");
        const { documents } = (await list.json()) as {
          documents: { id: string; status: string; error: string | null }[];
        };
        doc = documents.find((d) => d.id === id);
        return doc?.status;
      },
      { timeout: 30_000 },
    )
    .toBe("failed");
  expect(doc?.error).toMatch(CONNECT);
});

test("a drift run enqueues and terminates without a key (degraded, not dead)", async ({
  request,
}) => {
  const enqueue = await request.post("/api/v1/drift/runs");
  expect(enqueue.status()).toBe(202);
  const { id } = (await enqueue.json()) as { id: string };

  // Deterministic checks (stale, orphaned) still run; only the model-backed
  // contradiction pass is skipped, which the run reports as "degraded".
  await expect
    .poll(
      async () => {
        const list = await request.get("/api/v1/drift/runs");
        const { runs } = (await list.json()) as {
          runs: { id: string; status: string }[];
        };
        return runs.find((r) => r.id === id)?.status;
      },
      { timeout: 30_000 },
    )
    .toMatch(/done|degraded/);
});
