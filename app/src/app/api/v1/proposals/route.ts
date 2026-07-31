import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { NewProposalSchema } from "@/lib/schemas/proposals";
import { createProposal, proposalsSlice } from "@/lib/store";

/** GET /api/v1/proposals — Versions & changes page slice. */
export const GET = withChaos(async (): Promise<Response> =>
  Response.json(await proposalsSlice()),
);

/**
 * POST /api/v1/proposals — "Start a change proposal". Open to a Contributor (`graph:stage`,
 * same rank as staging a change on one — opening the branch that changes land on costs no
 * more than landing one). The acting session owns the branch, same rule `merge`/`publish`
 * follow for who the ledger names.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewProposalSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The proposal did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const created = await createProposal(
    parsed.data.name,
    parsed.data.intent ?? "",
    await sessionActor(req),
  );
  return Response.json(created, {
    status: 201,
    headers: { Location: `/api/v1/proposals/${created.id}` },
  });
});
