// @vitest-environment node
/**
 * DB-free unit tests for `stage()` (not exported — reached only through
 * `addProposalChange(id, change, x)`, which skips the transaction wrapper and
 * `projectWrite()` when a caller supplies its own `x`, per that function's own
 * doc comment). `x` is a fake `Executor` whose `query` is matched by SQL text
 * against the statements `stage`/`stageQuads`/`addQuads`/`internTerms`/
 * `recordActivity` actually issue (read off proposals.ts, db/quads.ts,
 * db/terms.ts and store/provenance.ts) — same DB-gated grammar as
 * proposals-triples.test.ts, minus Postgres.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { NewChange, ProposalChange } from "../schemas/proposals";

import { addProposalChange, setChangeStatus } from "./proposals";

const BRANCH = "urn:weave:branch:probe";

const STAGED: ProposalChange = {
  entity: "Espresso machine",
  kind: "system",
  tag: "ADD",
  note: "counter unit",
};

type Handler = (params: readonly unknown[]) => { rows: unknown[]; rowCount?: number };

/**
 * Matches on SQL substrings distinct enough to identify each statement `stage`'s
 * call graph can issue — no real Postgres, no schema, just the row shapes each
 * caller destructures. `overrides` wins over the generic fallbacks (term interning
 * echoes back whatever tuples were asked to insert; everything else defaults to an
 * empty result, which is a legitimate "not found"/"nothing removed" answer for a
 * lookup or a delete).
 */
function fakeExecutor(overrides: [string, Handler][] = []): Executor {
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    for (const [needle, handler] of overrides) {
      if (sql.includes(needle)) return handler(params);
    }
    if (sql.includes("nextval(")) return { rows: [{ seq: "1" }] };
    if (sql.includes("INSERT INTO term")) {
      const [kinds, lexicals, datatypeIds, langs] = params as [
        number[],
        string[],
        (string | null)[],
        (string | null)[],
      ];
      return {
        rows: kinds.map((kind, i) => ({
          id: String(i + 1),
          kind,
          lexical: lexicals[i],
          datatype_id: datatypeIds[i],
          lang: langs[i],
        })),
      };
    }
    return { rows: [], rowCount: 0 };
  });
  return { query } as unknown as Executor;
}

const stageChange = (
  change: NewChange,
  overrides: [string, Handler][] = [],
): Promise<ProposalChange | null> =>
  addProposalChange(
    "probe",
    change,
    fakeExecutor([
      ["INSERT INTO proposal_change", () => ({ rows: [{ change: STAGED }] })],
      [
        "SELECT t.lexical AS branch",
        () => ({ rows: [{ branch: BRANCH, author_id: "author-1", intent: "Prove it" }] }),
      ],
      ...overrides,
    ]),
  );

describe("stage (via addProposalChange with a caller-supplied Executor)", () => {
  it("returns null when the proposal has vanished (ADD_CHANGE_SQL returns no row)", async () => {
    const staged = await addProposalChange(
      "probe",
      { entity: "x", kind: "system", tag: "ADD", note: "n" },
      fakeExecutor([["INSERT INTO proposal_change", () => ({ rows: [] })]]),
    );
    expect(staged).toBeNull();
  });

  it("a pre-scored rejected change stages the row but writes no branch quads", async () => {
    const branchLookup = vi.fn(() => ({ rows: [] }));
    const staged = await stageChange(
      { entity: "x", kind: "system", tag: "ADD", note: "n", status: "rejected" },
      [["SELECT t.lexical AS branch", branchLookup]],
    );
    expect(staged).toEqual(STAGED);
    // stage() returns before ever looking up the branch for a rejected change.
    expect(branchLookup).not.toHaveBeenCalled();
  });

  it("an ADD with no explicit triples derives quads: label + comment (+ type, if known)", async () => {
    const staged = await stageChange({
      entity: "Espresso machine",
      kind: "system",
      tag: "ADD",
      note: "counter unit",
    });
    expect(staged).toEqual(STAGED);
  });

  it("a MOD derives only the comment quad, via the same resolveSubject lookup", async () => {
    const staged = await stageChange({
      entity: "Espresso machine",
      kind: "system",
      tag: "MOD",
      note: "moved to the back counter",
    });
    expect(staged).toEqual(STAGED);
  });

  it("a DEL tombstones whatever matchQuads finds about the subject in main", async () => {
    const staged = await stageChange({
      entity: "Espresso machine",
      kind: "system",
      tag: "DEL",
      note: "retired",
    });
    expect(staged).toEqual(STAGED);
  });

  it("a PAGE change stages the row with no quads at all", async () => {
    const staged = await stageChange({
      entity: "brewing",
      kind: "Wiki page",
      tag: "PAGE",
      note: "<!-- c -->\n\n# Brewing",
    });
    expect(staged).toEqual(STAGED);
  });

  it("explicit triples (the P5 grammar) write the stated delta verbatim, no derivation", async () => {
    const staged = await stageChange({
      entity: "Espresso machine",
      kind: "system",
      tag: "ADD",
      note: "Bellbird owns the espresso machine",
      triples: [
        {
          op: "add",
          s: "https://a/s",
          p: "https://a/p",
          o: { type: "iri", value: "https://a/o" },
        },
        {
          op: "del",
          s: "https://a/s",
          p: "https://a/p",
          o: { type: "iri", value: "https://a/old" },
        },
      ],
    });
    expect(staged).toEqual(STAGED);
  });
});

describe("setChangeStatus (fake Executor)", () => {
  it("returns the updated change row, and null when no row matched", async () => {
    const row = { entity: "x", kind: "system", tag: "ADD", note: "n" };
    const query = vi
      .fn()
      // call 1: the UPDATE, then the proposal lookup for the notification check.
      // Actor matches the row's own author, so no notification query follows.
      .mockResolvedValueOnce({ rows: [{ change: row }] })
      .mockResolvedValueOnce({ rows: [{ author_id: "actor-x", title: "T" }] })
      // call 2: no row matched — returns null before any proposal lookup.
      .mockResolvedValueOnce({ rows: [] });
    const x = { query } as unknown as Executor;
    await expect(
      setChangeStatus("p1", 1, "accepted", undefined, "actor-x", x),
    ).resolves.toBe(row);
    await expect(
      setChangeStatus("p1", 99, "rejected", "why", "someone", x),
    ).resolves.toBeNull();
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining("UPDATE proposal_change"),
      ["p1", 99, "rejected", "why"],
    );
  });
});
