// @vitest-environment node
import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, ctx, expectProblem, req } from "@/lib/api/test-utils";
import { getAuth } from "@/lib/auth";
import {
  failNextInvitationCancel,
  resetInvitations,
  seededInvitations,
} from "../../../../../../../test/auth-fixture";

import { DELETE } from "./route";

const AS_OWNER = asRole("owner");

// The fixture starts with no invitations — cancel needs a real (fixture) row
// to cancel, the same as createInvitation left behind in the live flow.
const seedInvitation = async (): Promise<string> => {
  const invitation = await getAuth().api.createInvitation({
    headers: new Headers(AS_OWNER),
    body: { email: "seed@bellbird.coffee", role: "contributor", organizationId: "org-1" },
  });
  return invitation.id;
};

beforeEach(() => {
  resetInvitations();
});

describe("DELETE /api/v1/members/invitations/{id}", () => {
  it("204s and cancels the invitation", async () => {
    const id = await seedInvitation();
    const res = await DELETE(
      req(`/api/v1/members/invitations/${id}`, { method: "DELETE", headers: AS_OWNER }),
      ctx({ id }),
    );
    expect(res.status).toBe(204);
  });

  it("404 problem+json for an unknown invitation", async () => {
    failNextInvitationCancel(
      new APIError("BAD_REQUEST", {
        message: "Invitation not found",
        code: "INVITATION_NOT_FOUND",
      }),
    );
    const res = await DELETE(
      req("/api/v1/members/invitations/nope", { method: "DELETE", headers: AS_OWNER }),
      ctx({ id: "nope" }),
    );
    await expectProblem(res, 404, "https://weave.dev/problems/not-found");
    expect(seededInvitations()).toHaveLength(0);
  });
});

describe("RBAC on DELETE /api/v1/members/invitations/{id}", () => {
  const cancel = async (role: string) => {
    const id = await seedInvitation();
    return DELETE(
      req(`/api/v1/members/invitations/${id}`, {
        method: "DELETE",
        headers: asRole(role),
      }),
      ctx({ id }),
    );
  };

  it("an Owner may revoke", async () => {
    expect((await cancel("owner")).status).toBe(204);
  });

  it.each(["steward", "contributor", "reader"])("%s may not", async (role) => {
    const body = await expectProblem(
      await cancel(role),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("invitation:cancel");
  });
});
