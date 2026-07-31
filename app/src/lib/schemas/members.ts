import { z } from "zod";

/**
 * The ASSIGNABLE roles — src/lib/auth/access.ts's four, which is the same vocabulary
 * `member.role` stores and `can()` reads (one vocabulary, decided 2026-07-29).
 *
 * `"owner,steward"` is not here: it is the bootstrap grant the first sign-up receives,
 * not something an Owner hands out, so it can be READ back on a member and never sent.
 */
export const MemberRoleSchema = z.enum(["owner", "steward", "contributor", "reader"]);

export const MemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  email: z.string().nullable(),
  initials: z.string(),
  role: z
    .string()
    .describe(
      "The permission role: 'owner', 'steward', 'contributor', 'reader', the " +
        "comma-separated bootstrap grant 'owner,steward', 'agent · scoped' for " +
        "software agents, or 'none' for a person with no account yet",
    ),
  type: z.enum(["person", "agent"]),
  status: z.enum(["active", "invited"]),
  lastActive: z.string(),
  you: z.boolean().optional(),
});
export type Member = z.infer<typeof MemberSchema>;

export const MembersResponseSchema = z.array(MemberSchema);

/** PATCH /members/\{id\} body — role change only (demonstrative mutation). */
export const PatchMemberSchema = z.object({
  role: MemberRoleSchema,
});
export type PatchMember = z.infer<typeof PatchMemberSchema>;

/**
 * POST /members/invite body. `role` is one of the four assignable roles — the same
 * restriction PatchMemberSchema puts on a role change, because an invite is a role
 * grant that has not been accepted yet.
 */
export const InviteMemberSchema = z.object({
  email: z.email(),
  role: MemberRoleSchema,
});
export type InviteMember = z.infer<typeof InviteMemberSchema>;

/** What POST /members/invite and DELETE /members/invitations/\{id\} return. */
export const InvitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: z.string(),
  status: z.string(),
  expiresAt: z.string(),
});
export type Invitation = z.infer<typeof InvitationSchema>;
