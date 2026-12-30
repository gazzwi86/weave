import { expect, test } from "@playwright/test";

import { ACCOUNTS, sessionCookies } from "../personas";
import { BASE_URL } from "../env";

/*
 * The MCP surface, end to end against the live stack: mint a real agent token
 * over the session-authenticated REST API, speak real MCP (Streamable HTTP,
 * official SDK client) through /api/mcp's bearer gate, and watch a write tool
 * land on a proposal branch visible over the same REST API. The vitest layers
 * (src/lib/mcp/*, src/app/api/mcp/*) prove the protocol against fakes; this
 * file proves the wiring those fakes hide — token row in Postgres, route auth,
 * store SQL, one round trip.
 */
test.use({
  storageState: { cookies: [...sessionCookies(ACCOUNTS.architect.email)], origins: [] },
});

// Dynamic imports: the MCP SDK is ESM-only and Playwright loads spec files over
// CJS require, so a top-level import fails before any test runs.
const mcpClient = async (token: string) => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } =
    await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const client = new Client({ name: "e2e-smoke", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE_URL}/api/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
};

const contentText = (result: unknown): string =>
  (result as { content: { type: string; text: string }[] }).content
    .map((c) => c.text)
    .join("\n");

test("a minted token speaks MCP: read, stage a write, never merge", async ({
  request,
}) => {
  const minted = await request.post("/api/v1/agent-tokens", {
    data: { label: "e2e smoke" },
  });
  expect(minted.status()).toBe(201);
  const { id, token } = (await minted.json()) as { id: string; token: string };
  expect(token).toMatch(/^wvat_/);

  const client = await mcpClient(token);
  try {
    // The published tool set — and proof there is no merge tool (decided 2026-07-30).
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("search");
    expect(names).toContain("propose_mutations");
    expect(names).not.toContain("merge_proposal");

    // A read tool answers from the seeded graph. HITS, not just a 200: `search` is
    // the tool every prompt reaches for first, and until
    // migrations/0030_search_writer.sql nothing wrote a single row to
    // `search_chunk` — so this call succeeded and returned `[]` forever, which a
    // caller reads as "the ontology has nothing on this". `isError` never noticed.
    const found = await client.callTool({
      name: "search",
      arguments: { query: "espresso" },
    });
    expect(found.isError).not.toBe(true);
    const hits = JSON.parse(contentText(found)) as {
      kind: string;
      iri: string | null;
      text: string;
    }[];
    expect(hits.length).toBeGreaterThan(0);
    // Every hit leads somewhere: an entity IRI `get_entity` takes, a term IRI, or a
    // wiki path `get_wiki_page` takes. A hit with no handle is a dead end.
    for (const hit of hits) {
      expect(["entity", "page", "term"]).toContain(hit.kind);
      expect(hit.iri).not.toBeNull();
      expect(hit.text.length).toBeGreaterThan(0);
    }
    // The glossary is indexed, not only the labels: "espresso" is the house word
    // that `crema` and `dialling in` are defined in terms of.
    expect(hits.some((h) => h.kind === "term")).toBe(true);

    // A word in a wiki paragraph, which no entity label carries — proof the page
    // bodies are chunked in rather than only their titles.
    const pages = await client.callTool({
      name: "search",
      arguments: { query: "loyalty" },
    });
    const pageHits = JSON.parse(contentText(pages)) as { kind: string }[];
    expect(pageHits.some((h) => h.kind === "page")).toBe(true);

    // A write tool stages — onto a branch, visible over REST, merged by nobody.
    const opened = await client.callTool({
      name: "open_proposal",
      arguments: { title: "E2E smoke proposal", intent: "Prove the wiring" },
    });
    expect(opened.isError).not.toBe(true);
    const { id: proposalId } = JSON.parse(contentText(opened)) as { id: string };

    const staged = await client.callTool({
      name: "propose_mutations",
      arguments: {
        proposalId,
        changes: [
          {
            entity: "E2E smoke",
            kind: "component",
            note: "e2e: one staged triple, review-gated",
            triples: [
              {
                op: "add",
                s: "https://ont.bellbird.coffee/component/e2e-smoke",
                p: "http://www.w3.org/2000/01/rdf-schema#comment",
                o: { type: "literal", value: "staged by the MCP e2e smoke" },
              },
            ],
          },
        ],
      },
    });
    expect(staged.isError).not.toBe(true);

    const proposal = await request.get(`/api/v1/proposals/${proposalId}`);
    expect(proposal.status()).toBe(200);
    const body = (await proposal.json()) as {
      status: string;
      changes: { note: string }[];
    };
    expect(body.status).not.toBe("merged");
    expect(body.changes.some((c) => c.note.includes("e2e"))).toBe(true);
  } finally {
    await client.close();
    // Revoke, and prove revocation is real: the next MCP call must 401.
    expect((await request.delete(`/api/v1/agent-tokens/${id}`)).status()).toBe(204);
  }
  await expect(mcpClient(token)).rejects.toThrow(/401/);
});

test("no token, no MCP", async () => {
  await expect(mcpClient("wvat_not_a_real_token")).rejects.toThrow(/401/);
});
