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

/** PATCH /types/\{id\} body — "extend": attach more custom properties to a type. */
export const ExtendTypeSchema = z.object({
  properties: z.array(PropertyDefSchema).min(1),
});
export type ExtendType = z.infer<typeof ExtendTypeSchema>;

/** A created/extended type as returned to the client — the kind plus its id. */
export const TypeRecordSchema = KindSchema.extend({ id: z.string() });
export type TypeRecord = z.infer<typeof TypeRecordSchema>;
