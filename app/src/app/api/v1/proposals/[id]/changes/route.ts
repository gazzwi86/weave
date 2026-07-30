import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { NewChangeSchema } from "@/lib/schemas/proposals";
import { addProposalChange, findProposal } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/proposals/\{id\}/changes — stage an ADD/MOD/DEL/PAGE change on a
 * proposal branch (demonstrative mutation).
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
  const change = await addProposalChange(id, parsed.data);
  if (change === null) {
    return problem("notFound", { detail: `No proposal with id '${id}'.`, instance });
  }
  return Response.json(change, {
    status: 201,
    headers: { Location: `/api/v1/proposals/${id}` },
  });
});
