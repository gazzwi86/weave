import { z } from "zod";

import {
  KindSchema,
  PropertyDefSchema,
  StratumIdSchema,
  SolidIdSchema,
} from "./graph.ts";

/** POST /types body — a new custom type. Mirrors NewTermSchema's shape (terms.ts). */
export const NewTypeSchema = z.object({
  label: z.string().min(1),
  stratum: StratumIdSchema,
  solid: SolidIdSchema,
  description: z.string().default(""),
  properties: z.array(PropertyDefSchema).default([]),
});
export type NewType = z.infer<typeof NewTypeSchema>;

/** PATCH /types/\{id\} body, legacy "extend" shape — attach more custom properties
 * to a type (the register's per-row "+ property" affordance, built-in included). */
export const ExtendTypeSchema = z.object({
  properties: z.array(PropertyDefSchema).min(1),
});
export type ExtendType = z.infer<typeof ExtendTypeSchema>;

/**
 * PATCH /types/\{id\} body — full edit (label, stratum, description, solid,
 * properties) via `TypeFormDrawer`'s edit mode. Every field optional so a caller
 * can send only what changed, but at least one must be present (`.refine` below) —
 * an empty PATCH is not a change. `properties`, when present, is the FULL
 * replacement set (added/removed/changed keys diffed server-side), unlike
 * `ExtendTypeSchema`'s additive-only list.
 */
export const UpdateTypeSchema = z
  .object({
    label: z.string().min(1).optional(),
    stratum: StratumIdSchema.optional(),
    solid: SolidIdSchema.optional(),
    description: z.string().optional(),
    properties: z.array(PropertyDefSchema).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field must change.",
  });
export type UpdateType = z.infer<typeof UpdateTypeSchema>;

/**
 * DELETE /types/\{id\} body — decision 7B's delete-modal resolution for the
 * type's entities: delete them with it, or reassign them to another type first.
 */
export const DeleteTypeSchema = z.discriminatedUnion("entities", [
  z.object({ entities: z.literal("delete") }),
  z.object({ entities: z.literal("reassign"), reassignTo: z.string().min(1) }),
]);
export type DeleteType = z.infer<typeof DeleteTypeSchema>;

/** A created/extended type as returned to the client — the kind plus its id. */
export const TypeRecordSchema = KindSchema.extend({ id: z.string() });
export type TypeRecord = z.infer<typeof TypeRecordSchema>;
