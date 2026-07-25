import { z } from "zod";

export const MemberRoleSchema = z.enum(["Workspace admin", "Modeller", "Reviewer"]);

export const MemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  email: z.string().nullable(),
  initials: z.string(),
  role: z
    .string()
    .describe("One of the human roles, or 'agent · scoped' for software agents"),
  type: z.enum(["person", "agent"]),
  status: z.enum(["active", "invited"]),
  lastActive: z.string(),
  you: z.boolean().optional(),
});
export type Member = z.infer<typeof MemberSchema>;

export const MembersResponseSchema = z.array(MemberSchema);

/** PATCH /members/{id} body — role change only (demonstrative mutation). */
export const PatchMemberSchema = z.object({
  role: MemberRoleSchema,
});
export type PatchMember = z.infer<typeof PatchMemberSchema>;
