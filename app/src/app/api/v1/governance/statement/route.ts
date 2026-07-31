import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { NewStatementSchema } from "@/lib/schemas/governance";
import { createStatement } from "@/lib/store";

/**
 * POST /api/v1/governance/statement — hand-author a governing sentence: writes
 * `gov_statement` (+ `gov_statement_dictates`). Not Steward-only — the Governance
 * template's own comment on `onNew` is explicit that a statement is "an extraction
 * hint", not a shape edit, so this costs `graph:stage` (Contributor-and-up), the
 * same seat as staging a wiki change.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewStatementSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The statement did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const created = await createStatement(parsed.data);
  if (created === null) {
    return problem("conflict", {
      detail: `A statement named '${parsed.data.name}' already exists.`,
      instance,
    });
  }
  return Response.json(created, {
    status: 201,
    headers: { Location: "/api/v1/governance" },
  });
});
