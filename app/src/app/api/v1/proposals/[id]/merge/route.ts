import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { MergeRequestSchema, type MergeResponse } from "@/lib/schemas/proposals";
import { findProposal, mergeProposal } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/proposals/\{id\}/merge — replay a branch delta into main, behind the
 * SHACL gate (`lib/store/merge.ts`, .SPEC.md §6/§7). Nothing auto-merges: this is the
 * human action §4 requires, and there is no path to it from an agent.
 *
 * THE BODY (`MergeRequestSchema`, 2026-07-31) says what becomes of the changes the merge
 * is not taking — only accepted ones are replayed. `{reject: [seq…]}` rejects those in
 * place; everything else non-accepted is carried to an auto-created follow-up proposal.
 * An absent or unparseable body is `{}`, which carries everything: the outcome that
 * loses nothing is the one a caller gets by saying nothing.
 *
 * A REFUSED MERGE IS 200, NOT 409. The gate refusing is the endpoint working: the
 * request was well-formed, the resource state is legal, the server did exactly what
 * was asked — evaluate the post-merge graph and merge iff it is clean — and reports
 * what it found. `{merged: false, blocking: [...]}` is that report.
 *
 * The concrete reason it is not a 409 problem document is that the caller could not
 * then USE the violations. `scripts/openapi.mjs` emits `$ref: Problem` for every
 * problem response — a problem body has no per-route schema, so `blocking` would ride
 * as an extension member the contract cannot describe and the typed client
 * (`lib/api/client.ts`) would surface untyped inside `ApiError.problem`. As a 200 it
 * is `MergeResponseSchema`: in openapi.json, checked, and the thing the caller has to
 * act on. 409 stays what §8's catalogue says it is — "request conflicts with resource
 * state" — and that is the ALREADY-MERGED case below, which no retry can fix. A
 * refusal, by contrast, is fixable: stage more changes and call again.
 *
 * ROLE CHECK IS `graph:merge` (docs/standards/rbac-multi-tenancy.md: Steward and Owner
 * only). `withChaos` → `requireSession` then `requirePermission` enforces it before this
 * handler runs, off the one route → permission table in `src/lib/auth/access.ts` — this
 * route declares nothing of its own.
 *
 * NO `Idempotency-Key`. §8 says mutations accept one, and offers the alternative in
 * the same paragraph: "POST-created resources are additionally guarded by natural-key
 * conflict checks". Merge already has that guard, in the database — `MARK_MERGED_SQL`
 * carries `AND status <> 'merged'` — so a replayed merge lands on the 409 below rather
 * than merging twice. Adding the replay cache would HIDE that 409 behind a stored 200
 * and tell a retrying client it had merged something it had not.
 */
export const POST = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const proposal = await findProposal(id);
  if (!proposal) {
    return problem("notFound", { detail: `No proposal with id '${id}'.`, instance });
  }
  if (proposal.status === "merged") {
    return problem("conflict", {
      detail: `Proposal '${proposal.name}' is already merged.`,
      instance,
    });
  }
  // A MERGE MERGES ACCEPTED CHANGES, so with none accepted there is nothing to merge —
  // 409 for the same reason "already merged" is one: the request is well-formed and the
  // resource state refuses it. The button that sends this is disabled in the same case;
  // this is the boundary saying so, because a disabled button is not a check.
  if (!proposal.changes.some((c) => c.status === "accepted")) {
    return problem("conflict", {
      detail: `Proposal '${proposal.name}' has no accepted changes — accept at least one before merging.`,
      instance,
    });
  }
  const raw: unknown = await req.json().catch(() => ({}));
  const parsed = MergeRequestSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The merge request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  // The ledger records WHO merged, and that is the session, never the proposal's
  // author (§4 — a merge is a person's own act). See `lib/store/merge.ts` rule 4.
  const result = await mergeProposal(id, await sessionActor(req), parsed.data);
  if (result === null) {
    return problem("notFound", { detail: `No proposal with id '${id}'.`, instance });
  }
  const body: MergeResponse = {
    merged: result.merged,
    blocking: result.blocking,
    added: result.added,
    removed: result.removed,
    followUpId: result.followUpId,
    movedToFollowUp: result.movedToFollowUp,
    rejected: result.rejected,
  };
  return Response.json(body);
});
