import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import {
  DeleteTypeSchema,
  ExtendTypeSchema,
  UpdateTypeSchema,
} from "@/lib/schemas/types";
import { deleteType, extendType, updateType } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/types/\{id\} — two request shapes on one route, both staged as a
 * proposal change (decision 7B, store/types.ts's header):
 *  - `{ properties }` only — the register's per-row "+ property" affordance,
 *    additive-only, built-in types included (`ExtendTypeSchema`/`extendType`).
 *  - anything else — `TypeFormDrawer`'s edit-mode full form, diffed server-side
 *    against the current type (`UpdateTypeSchema`/`updateType`).
 * A body of exactly `{ properties }` is unambiguous for the additive case; the full
 * edit always carries `label` too, so the two never collide.
 *
 * Steward-and-Owner only (`governance:shape`) — same tier as creating a type, since
 * editing/extending is the same TBox-mutating act.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const raw: unknown = await req.json().catch(() => null);
  const author = await sessionActor(req);
  const isExtend =
    raw !== null &&
    typeof raw === "object" &&
    Object.keys(raw).length === 1 &&
    "properties" in raw;

  if (isExtend) {
    const parsed = ExtendTypeSchema.safeParse(raw);
    if (!parsed.success) {
      return problem("validationFailed", {
        detail: "The property draft did not validate.",
        instance,
        errors: zodIssuesToErrors(parsed.error.issues),
      });
    }
    const staged = await extendType(id, parsed.data, author);
    if (staged === null) {
      return problem("notFound", { detail: `No type with id '${id}'.`, instance });
    }
    return Response.json(staged);
  }

  const parsed = UpdateTypeSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The type edit did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const staged = await updateType(id, parsed.data, author);
  if (staged === null) {
    return problem("notFound", {
      detail: `No type with id '${id}', or nothing changed.`,
      instance,
    });
  }
  return Response.json(staged);
});

/**
 * DELETE /api/v1/types/\{id\} — decision 7B's delete-modal: stages the type's
 * retraction together with the caller's resolution for its entities (delete or
 * reassign, `DeleteTypeSchema`) as one proposal change. 404 on an unknown type id;
 * 400 when a reassign target doesn't exist or is the type itself.
 *
 * Steward-and-Owner only (`governance:shape`) — same tier as creating a type.
 */
export const DELETE = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = DeleteTypeSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The delete resolution did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const author = await sessionActor(req);
  const staged = await deleteType(id, parsed.data, author);
  if (staged === null) {
    return problem("notFound", {
      detail: `No type with id '${id}', or the reassign target is invalid.`,
      instance,
    });
  }
  return Response.json(staged);
});
