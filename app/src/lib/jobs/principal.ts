/**
 * Principals for background jobs — closing the gap `tools/registry.ts` describes:
 * `runTool` refuses a caller with `principal: null`, and every pg-boss job
 * (insights, drift, ingest extraction) runs with none today. This module gives a
 * job two ways to get one, both in `AgentPrincipal`'s own shape (`../mcp/tokens`)
 * so a job-time caller and a request-time caller are the same notion of identity,
 * not a parallel one.
 *
 * WIRED: `ingest/extract.ts`, `insights/suggest.ts` and `drift/contradictions.ts`
 * all build their `ToolContext` from `jobPrincipal` below.
 */
import { getPool, type Executor } from "../db/pool";
import type { AgentPrincipal } from "../mcp/tokens";

/**
 * The identity a job runs as when no human queued it — a scheduled or system-
 * initiated run. `role: "reader"` is the lowest rank `can()` (`../auth/access.ts`)
 * recognises: every `permission: null` read tool costs exactly that, and the
 * cheapest write tool costs `graph:stage` (contributor rank), which "reader" never
 * clears. So this principal can read the graph and nothing else, by construction —
 * raising it needs a `MIN_RANK` change in access.ts, not an edit here.
 *
 * `userId`/`tokenId` are sentinels, never a real `user`/`agent_token` row: nothing
 * here mints a token or claims a human queued the work. `label`/`role` register it
 * in provenance as software, not a person — the same distinction
 * `store/provenance.ts`'s `AgentType` ('Person' | 'SoftwareAgent') already draws,
 * and why the name is `weave-system` rather than anything a person could be named.
 */
export const SYSTEM_PRINCIPAL: AgentPrincipal = {
  userId: "system",
  role: "reader",
  tokenId: "system",
  label: "weave-system",
};

/**
 * Resolves the principal for a job queued by a human, from the NAME already
 * recorded at enqueue time — `insight_run.requested_by`, `drift_run.requested_by`,
 * `ingest_document.created_by` are all `sessionActor`'s `session.user.name`
 * (`lib/api/handler.ts`), the same actor key `proposal.author_id` and
 * `provenance.actor_id` already use (`mcp/tokens.ts`'s `getUserName` comment) — so
 * this follows the existing identity convention rather than adding a second one.
 *
 * RESOLVED AT RUN TIME, deliberately not persisted in the job payload: `role` comes
 * from `member` fresh on every call — the same query `sessionRole` runs for a live
 * request (`auth/index.ts`) — so a user removed or demoted since enqueue time runs
 * the job under their CURRENT rights, never a stale snapshot minted at queue time.
 * Payload-carried role would be simpler (no query, no dependency on the row still
 * existing) but reopens exactly the "stale elevated rights" question the brief
 * calls out: a Steward demoted to Reader an hour after queuing a run would still
 * have their job execute as Steward. Run-time resolution is the one line of
 * defence against that, so it wins over the simpler option.
 *
 * Returns `null` — never a synthesized principal — when the name matches no user,
 * or the user now has no membership (removed since enqueue). `runTool`'s existing
 * "no principal" refusal is the correct response to both; this function does not
 * duplicate that decision, it just declines to manufacture an identity that no
 * longer exists.
 */
export async function resolvePrincipalForUser(
  name: string,
  x: Executor = getPool(),
): Promise<AgentPrincipal | null> {
  const { rows } = await x.query<{ id: string; role: string }>(
    `SELECT u.id, m.role
     FROM "user" u
     JOIN member m ON m."userId" = u.id
     WHERE u.name = $1
     ORDER BY m."createdAt", m.id
     LIMIT 1`,
    [name],
  );
  const row = rows.at(0);
  if (row === undefined) return null;
  return { userId: row.id, role: row.role, tokenId: "job", label: "job" };
}

/**
 * The principal a background job actually runs its tools as: the queuer when they
 * are still a member, `SYSTEM_PRINCIPAL` when they are not.
 *
 * THE FALLBACK IS NOT A PRIVILEGE WORKAROUND, and that is why it is the choice.
 * Every tool these three surfaces declare is a READ tool with `permission: null`
 * (`tools/registry.ts`), and `runTool` only checks a permission when one is
 * declared — so "reader" and "steward" reach exactly the same tools here. The
 * fallback therefore grants nothing the resolved principal would not have granted,
 * for this tool set, by construction. If a job ever declares a tool that costs a
 * permission, `SYSTEM_PRINCIPAL`'s reader floor refuses that call and says so, which
 * is the correct outcome rather than a silent escalation.
 *
 * The alternative — fail the run with `failure_reason` — was rejected because it
 * pays a real cost for no security gain: a document queued last week stops being
 * extractable the day HR removes the person who uploaded it, and a steward's only
 * fix is to re-upload it under their own name. The run still records honestly what
 * happened: provenance shows `weave-system`, a software agent, not the departed
 * person, so nothing here claims a human did work they did not do.
 */
export async function jobPrincipal(
  name: string | null,
  x: Executor = getPool(),
): Promise<AgentPrincipal> {
  if (name === null) return SYSTEM_PRINCIPAL;
  return (await resolvePrincipalForUser(name, x)) ?? SYSTEM_PRINCIPAL;
}
