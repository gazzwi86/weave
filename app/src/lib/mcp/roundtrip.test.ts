// @vitest-environment node
/**
 * ONE DB-gated test, one rolled-back transaction, shared dev DB — copying
 * `src/lib/store/proposals-triples.test.ts`'s discipline exactly (see its header for
 * why: `provenance`'s hash chain cannot be un-committed, so nothing here may COMMIT).
 *
 * Proves the real path end to end: an MCP `Client`, over `InMemoryTransport`, calling
 * `open_proposal` then `propose_mutations` against `buildMcpServer` wired to `tx` —
 * and the resulting quads are readable back from the branch graph in Postgres.
 */
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { getPool } from "../db/pool";
import { matchQuads } from "../db/quads";
import { iri } from "../store/triples";

import { buildMcpServer } from "./tools";
import type { AgentPrincipal } from "./tokens";

const CONTRIBUTOR: AgentPrincipal = {
  userId: "user-mcp-probe",
  role: "contributor",
  tokenId: "tok-probe",
  label: "MCP round-trip probe",
};

const ALL = { limit: 100, offset: 0 };

describe.skipIf(!process.env.DATABASE_URL)(
  "MCP write tools round trip (Postgres)",
  () => {
    let tx: PoolClient;

    beforeAll(async () => {
      tx = await getPool().connect();
      await tx.query("BEGIN");
    });
    afterAll(async () => {
      await tx.query("ROLLBACK");
      tx.release();
      await getPool().end();
    });

    it("open_proposal then propose_mutations lands real quads on the branch graph", async () => {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      const server = buildMcpServer(CONTRIBUTOR, tx);
      const client = new Client({ name: "roundtrip-probe", version: "1.0.0" });
      await Promise.all([
        client.connect(clientTransport),
        server.connect(serverTransport),
      ]);

      const opened = await client.callTool({
        name: "open_proposal",
        arguments: { title: "MCP probe", intent: "Prove the write path lands quads." },
      });
      expect(opened.isError).not.toBe(true);
      const proposal = JSON.parse((opened.content as { text: string }[])[0].text) as {
        id: string;
      };

      const S = "https://ont.bellbird.coffee/component/mcp-probe-machine";
      const P = "https://www.w3.org/2000/01/rdf-schema#label";
      const staged = await client.callTool({
        name: "propose_mutations",
        arguments: {
          proposalId: proposal.id,
          changes: [
            {
              entity: "MCP probe machine",
              kind: "component",
              note: "staged by the MCP round-trip test",
              triples: [
                {
                  op: "add",
                  s: S,
                  p: P,
                  o: { type: "literal", value: "MCP Probe Machine" },
                },
              ],
            },
          ],
        },
      });
      expect(staged.isError).not.toBe(true);

      const branch = `urn:weave:branch:${proposal.id}`;
      const inBranch = await matchQuads(tx, { g: iri(branch), s: iri(S) }, ALL);
      expect(inBranch.total).toBe(1);
      expect(inBranch.rows[0].o).toEqual({ kind: "literal", value: "MCP Probe Machine" });
    });
  },
);
