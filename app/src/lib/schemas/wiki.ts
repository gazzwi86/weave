import { z } from "zod";

export const WikiPageTypeSchema = z.enum([
  "company-note",
  "domain-note",
  "capability-note",
  "product-note",
  "policy-doc",
]);

export const WikiRevisionSchema = z.object({
  who: z.string(),
  when: z.string(),
  what: z.string(),
  diff: z
    .array(z.object({ op: z.enum(["ctx", "add", "del"]), text: z.string() }))
    .optional(),
});

const WikiPageMetaFields = {
  id: z.string().describe("Path-shaped id, e.g. domains/kitchen/food-safety"),
  title: z.string(),
  type: WikiPageTypeSchema,
  tags: z.array(z.string()),
  entities: z
    .array(z.string())
    .describe("Frontmatter `resource` — linked graph node ids"),
  governanceDoc: z
    .string()
    .optional()
    .describe("Set on policy-doc pages: the governance document name (W2 dual-surface)"),
  by: z.string(),
  when: z.string(),
};

export const WikiPageMetaSchema = z.object(WikiPageMetaFields);
export type WikiPageMeta = z.infer<typeof WikiPageMetaSchema>;

/** Full page: body paragraphs use the mock's markdown conventions
 * (`## ` headings, [[path|label]] wikilinks, \{\{ent:id\}\} / \{\{stmt:Name\}\} / \{\{gap:name\}\} chips). */
export const WikiPageSchema = z.object({
  ...WikiPageMetaFields,
  revisions: z.array(WikiRevisionSchema).optional(),
  body: z.array(z.string()),
});
export type WikiPage = z.infer<typeof WikiPageSchema>;

/** Wiki nav slice: section labels + page metadata for the document tree. */
export const WikiListResponseSchema = z.object({
  types: z.array(WikiPageTypeSchema),
  sections: z.record(z.string(), z.string()),
  pages: z.array(WikiPageMetaSchema),
});
export type WikiListResponse = z.infer<typeof WikiListResponseSchema>;
