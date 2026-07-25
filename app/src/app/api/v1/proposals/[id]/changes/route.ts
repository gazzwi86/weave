import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import { NewChangeSchema, type ProposalChange } from "@/lib/schemas/proposals";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/proposals/{id}/changes — stage an ADD/MOD/DEL/PAGE change on a
 * proposal branch (demonstrative mutation). In-memory only.
 */
export const POST = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const proposal = db.proposals.proposals.find((p) => p.id === id);
  if (!proposal) {
    return problem("notFound", { detail: `No proposal with id '${id}'.`, instance });
  }
  if (proposal.status === "merged") {
    return problem("conflict", {
      detail: `Proposal '${proposal.name}' is merged — its change set is frozen.`,
      instance,
    });
  }
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewChangeSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The change did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const change: ProposalChange = { ...parsed.data, reviewed: false };
  proposal.changes.push(change);
  return Response.json(change, {
    status: 201,
    headers: { Location: `/api/v1/proposals/${id}` },
  });
});
