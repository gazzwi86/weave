// @vitest-environment node
import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import {
  failNextInvitationCreate,
  resetInvitations,
  seededInvitations,
} from "../../../../../../test/auth-fixture";
import type { Invitation } from "@/lib/schemas/members";

import { POST } from "./route";

beforeEach(() => {
  resetInvitations();
});

const AS_OWNER = asRole("owner");

describe("POST /api/v1/members/invite", () => {
  it("creates a pending invitation", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/members/invite",
        "POST",
        { email: "new@bellbird.coffee", role: "contributor" },
        AS_OWNER,
      ),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<Invitation>(res);
    expect(body).toMatchObject({
      email: "new@bellbird.coffee",
      role: "contributor",
      status: "pending",
    });
    expect(seededInvitations()).toHaveLength(1);
  });

  it("400 problem+json on an invalid body", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/members/invite",
        "POST",
        { email: "not-an-email", role: "contributor" },
        AS_OWNER,
      ),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.[0]?.path).toBe("email");
  });

  it("maps USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION to 409 problem+json", async () => {
    failNextInvitationCreate(
      new APIError("BAD_REQUEST", {
        message: "This user is already invited to this organization",
        code: "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION",
      }),
    );
    const res = await POST(
      jsonReq(
        "/api/v1/members/invite",
        "POST",
        { email: "dup@bellbird.coffee", role: "contributor" },
        AS_OWNER,
      ),
    );
    const body = await expectProblem(res, 409, "https://weave.dev/problems/conflict");
    expect(body.status).toBe(409);
  });

  it("maps the plugin's own rank-ceiling refusal to 403 problem+json", async () => {
    // Belt-and-braces: `access.ts`'s `invitation:create` gate (RBAC below)
    // already refuses non-Owners before this route runs — this proves the
    // SECOND, independent check (the plugin's own `creatorRole`) is mapped
    // too, in case an Owner is ever allowed to invite above their own rank.
    failNextInvitationCreate(
      new APIError("FORBIDDEN", {
        message: "You are not allowed to invite a user with this role",
        code: "YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE",
      }),
    );
    const res = await POST(
      jsonReq(
        "/api/v1/members/invite",
        "POST",
        { email: "over-rank@bellbird.coffee", role: "owner" },
        AS_OWNER,
      ),
    );
    const body = await expectProblem(res, 403, "https://weave.dev/problems/forbidden");
    expect(body.status).toBe(403);
  });
});

describe("RBAC on POST /api/v1/members/invite", () => {
  const invite = (role: string) =>
    POST(
      jsonReq(
        "/api/v1/members/invite",
        "POST",
        { email: "someone@bellbird.coffee", role: "contributor" },
        asRole(role),
      ),
    );

  it("an Owner may invite", async () => {
    expect((await invite("owner")).status).toBe(201);
  });

  it.each(["steward", "contributor", "reader"])(
    "%s may not — nobody may invite above their own rank, and here that's " +
      "everyone but the Owner",
    async (role) => {
      const body = await expectProblem(
        await invite(role),
        403,
        "https://weave.dev/problems/forbidden",
      );
      expect(body.detail).toContain("invitation:create");
    },
  );
});
