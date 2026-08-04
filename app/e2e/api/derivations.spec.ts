import { expect, test } from "@playwright/test";

import { ACCOUNTS, sessionCookies } from "../personas";

/*
 * The whole derivation loop against the seeded stack (axioms-and-reasoner.md
 * §19.7 task 8): run → exclude one conclusion → apply the rest → accept every
 * staged change → merge → the merged fact answers true over main, the derived
 * graph no longer holds it, and a second run does not re-propose what got
 * excluded. Auth/fixture shape copied from contracts.spec.ts — one signed-in
 * persona, the architect, because run/exclude/apply/merge all need Steward-or-
 * above and the architect is Owner (RANK.owner > RANK.steward covers every
 * permission this loop touches).
 */
test.use({
  storageState: { cookies: [...sessionCookies(ACCOUNTS.architect.email)], origins: [] },
});

const MAIN_GRAPH = "urn:weave:graph:main";
const DERIVED_GRAPH = "urn:weave:graph:derived";

interface DerivedFactRow {
  runId: string;
  seq: number;
  axiomIri: string;
  s: string;
  p: string;
  o: string;
  oKind: string;
  status: "pending" | "excluded" | "applied";
}

interface RunDetail {
  id: string;
  status: "running" | "done" | "capped" | "degraded" | "failed";
  facts: DerivedFactRow[];
}

interface ProposalChange {
  status: string;
}

interface Proposal {
  id: string;
  status: string;
  changes: ProposalChange[];
}

async function askTriple(
  request: import("@playwright/test").APIRequestContext,
  graph: string,
  s: string,
  p: string,
  o: string,
  oKind: string,
): Promise<boolean> {
  const objectTerm = oKind === "Literal" ? JSON.stringify(o) : `<${o}>`;
  const sparql = `ASK { GRAPH <${graph}> { <${s}> <${p}> ${objectTerm} } }`;
  const res = await request.post("/api/v1/query", { data: { sparql } });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { form: string; boolean?: boolean };
  expect(body.form).toBe("ASK");
  return body.boolean === true;
}

/** Poll GET .../runs/ID until the background job finishes (any terminal status). */
async function waitForRun(
  request: import("@playwright/test").APIRequestContext,
  id: string,
): Promise<RunDetail> {
  const terminal = new Set(["done", "capped", "degraded", "failed"]);
  for (let i = 0; i < 60; i++) {
    const res = await request.get(`/api/v1/derivations/runs/${id}`);
    expect(res.status()).toBe(200);
    const detail = (await res.json()) as RunDetail;
    if (terminal.has(detail.status)) return detail;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`derivation run '${id}' did not finish in time`);
}

test("the full derivation loop: run, exclude, apply, accept, merge", async ({
  request,
}) => {
  const started = await request.post("/api/v1/derivations/runs", { data: {} });
  expect(started.status()).toBe(202);
  const { id: runId } = (await started.json()) as { id: string };

  const run = await waitForRun(request, runId);
  expect(run.status).toBe("done");
  const pending = run.facts.filter(
    (f) => f.status === "pending" && f.oKind !== "BlankNode",
  );
  // cax-sco fires reliably against the seeded stack (kinds carry rdfs:subClassOf
  // to their stratum class — scripts/graph-triples.mjs), so a real run derives
  // at least two facts without any synthetic setup.
  expect(pending.length).toBeGreaterThanOrEqual(2);

  const excludedFact = pending.at(0);
  const survivingFact = pending.at(1);
  if (excludedFact === undefined || survivingFact === undefined) {
    throw new Error("test setup bug: fewer than two pending facts");
  }
  // A real run over the whole seeded graph derives one `rdf:type Element`
  // fact per entity (owlrl:cax-sco firing broadly), not just one or two —
  // merging all of them would rewrite most of the seed graph and collide
  // with every other e2e spec's assumptions about it. Exclude everything
  // but one surviving fact: apply_derivation's exclude mechanism is exactly
  // as exercised as excluding a single fact would, and main only gains the
  // one triple this test itself asserts on.
  const rest = [survivingFact];
  const excludeSeqs = pending
    .filter((f) => f.seq !== survivingFact.seq)
    .map((f) => f.seq);

  const excludeRes = await request.post(`/api/v1/derivations/runs/${runId}/exclusions`, {
    data: { seqs: excludeSeqs, reason: "not applicable here" },
  });
  expect(excludeRes.status()).toBe(200);
  expect((await excludeRes.json()) as { excluded: number }).toEqual({
    excluded: excludeSeqs.length,
  });

  const applyRes = await request.post(`/api/v1/derivations/runs/${runId}/apply`, {
    data: {},
  });
  expect(applyRes.status()).toBe(201);
  const applied = (await applyRes.json()) as {
    proposalId: string;
    applied: number;
    excluded: number;
  };
  expect(applied.applied).toBe(rest.length);
  expect(applied.proposalId.length).toBeGreaterThan(0);

  const proposalRes = await request.get(`/api/v1/proposals/${applied.proposalId}`);
  expect(proposalRes.status()).toBe(200);
  const proposal = (await proposalRes.json()) as Proposal;
  expect(proposal.changes.length).toBeGreaterThan(0);

  // `changes` returns in seq order (proposals.ts's CHANGES query) but does not
  // expose seq itself (ProposalChangeSchema has no such field), so the array
  // index IS the seq: apply_derivation's writer is the only writer on this
  // proposal, starting at 0 with no gaps.
  for (let seq = 0; seq < proposal.changes.length; seq += 1) {
    const patchRes = await request.patch(
      `/api/v1/proposals/${applied.proposalId}/changes/${String(seq)}`,
      { data: { status: "accepted" } },
    );
    expect(patchRes.status()).toBe(200);
  }

  const mergeRes = await request.post(`/api/v1/proposals/${applied.proposalId}/merge`, {
    data: {},
  });
  expect(mergeRes.status()).toBe(200);
  const merged = (await mergeRes.json()) as { merged: boolean };
  expect(merged.merged).toBe(true);

  // The derived fact's triple answers true over main…
  const surviving = rest.at(0);
  if (surviving === undefined)
    throw new Error("test setup bug: nothing survived exclusion");
  expect(
    await askTriple(
      request,
      MAIN_GRAPH,
      surviving.s,
      surviving.p,
      surviving.o,
      surviving.oKind,
    ),
  ).toBe(true);

  // …the derived (audit) graph no longer holds it — merge's post-merge cleanup
  // (store/merge.ts's replay) removes merged adds from urn:weave:graph:derived.
  expect(
    await askTriple(
      request,
      DERIVED_GRAPH,
      surviving.s,
      surviving.p,
      surviving.o,
      surviving.oKind,
    ),
  ).toBe(false);

  // A second run does not re-propose the excluded conclusion: axiom_exception
  // is keyed by conclusion identity, not by run (warning 4).
  const started2 = await request.post("/api/v1/derivations/runs", { data: {} });
  expect(started2.status()).toBe(202);
  const { id: runId2 } = (await started2.json()) as { id: string };
  const run2 = await waitForRun(request, runId2);
  expect(run2.status).toBe("done");
  const reproposed = run2.facts.some(
    (f) =>
      f.axiomIri === excludedFact.axiomIri &&
      f.s === excludedFact.s &&
      f.p === excludedFact.p &&
      f.o === excludedFact.o,
  );
  expect(reproposed).toBe(false);
});
