import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { ChangeReviewSchema } from "@/lib/schemas/proposals";
import { findProposal, setChangeStatus } from "@/lib/store";

type Ctx = { params: Promise<{ id: string; seq: string }> };

/**
 * PATCH /api/v1/proposals/\{id\}/changes/\{seq\} — the human review action on ONE staged
 * change (P5): accept or reject, with a note. Rejecting requires `reviewNote`
 * (`ChangeReviewSchema`'s own refinement) — .SPEC.md §10: "Rejection requires a
 * short reason, stored on the change; re-extraction of the same source carries prior
 * rejections into the prompt as 'do not re-propose'" (src/lib/store/ingest.ts
 * `rejectedClaimsForDocument`).
 *
 * This does not touch branch quads: a change already staged as pending has its
 * quads written; accepting is a review record, not a re-stage, and un-staging a
 * rejected-after-the-fact change is out of scope here (the merge gate is the last
 * word on what reaches main).
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id, seq: seqRaw } = await ctx.params;
  const seq = Number(seqRaw);
  if (!Number.isInteger(seq) || seq < 0) {
    return problem("validationFailed", {
      detail: `'${seqRaw}' is not a valid change sequence number.`,
      instance,
    });
  }

  const proposal = await findProposal(id);
  if (proposal === null) {
    return problem("notFound", { detail: `No proposal with id '${id}'.`, instance });
  }

  const raw: unknown = await req.json().catch(() => null);
  const parsed = ChangeReviewSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The review did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  const change = await setChangeStatus(
    id,
    seq,
    parsed.data.status,
    parsed.data.reviewNote,
    await sessionActor(req),
  );
  if (change === null) {
    return problem("notFound", {
      detail: `No change #${String(seq)} on proposal '${id}'.`,
      instance,
    });
  }
  return Response.json(change);
});
