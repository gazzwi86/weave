/**
 * `open_proposal` — there is no `store/proposals.ts` export for "start a branch"
 * (every existing caller opens one inline: `interviews/engine.ts`'s `ensureProposal`,
 * `store/ingest.ts`), so this copies that exact pattern rather than inventing a new
 * one. `opened_label` is always the literal `'today'` at every one of those call
 * sites (the column is a display label the read side re-derives relative to now, not
 * a stored date), so this matches.
 */
import { randomUUID } from "node:crypto";

import { getPool, type Executor } from "../db/pool";
import { internTerm } from "../db/terms";
import { findProposal } from "../store/proposals";
import { iri } from "../store/triples";
import type { Proposal } from "../schemas/proposals";

/**
 * Opens a proposal branch authored by `authorName` (the minting human's display
 * name — `proposal.author_id` is a name, not a user id; see roundtrip.test.ts's
 * "Rod Sampera"). Returns the full `Proposal` the caller can hand back as the tool
 * result.
 */
export async function openProposal(
  title: string,
  intent: string,
  authorName: string,
  x: Executor = getPool(),
): Promise<Proposal> {
  const id = randomUUID();
  const branch = `urn:weave:branch:${id}`;
  const graphId = await internTerm(x, iri(branch));
  await x.query(
    `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
     VALUES ($1, $2, $3, $4, $5, 'today')`,
    [id, graphId, title, authorName, intent],
  );
  const proposal = await findProposal(id, x);
  // findProposal cannot miss what was just inserted in the same transaction/executor.
  if (proposal === null) throw new Error(`opened proposal '${id}' vanished on read-back`);
  return proposal;
}
