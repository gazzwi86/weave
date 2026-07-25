import { describe, expect, it } from "vitest";

import { socialProvidersFromEnv } from "./providers";

describe("socialProvidersFromEnv", () => {
  it("offers nothing when no OAuth credentials are set", () => {
    expect(socialProvidersFromEnv({})).toEqual({});
  });

  it("offers each provider independently", () => {
    const providers = socialProvidersFromEnv({
      GOOGLE_CLIENT_ID: "gid",
      GOOGLE_CLIENT_SECRET: "gsecret",
    });
    expect(providers.google).toMatchObject({ clientId: "gid", clientSecret: "gsecret" });
    expect(providers.microsoft).toBeUndefined();
  });

  it("treats a half-configured provider as absent", () => {
    expect(socialProvidersFromEnv({ MICROSOFT_CLIENT_ID: "mid" })).toEqual({});
  });

  it("defaults the Microsoft tenant to common", () => {
    const providers = socialProvidersFromEnv({
      MICROSOFT_CLIENT_ID: "mid",
      MICROSOFT_CLIENT_SECRET: "msecret",
    });
    expect(providers.microsoft).toMatchObject({ tenantId: "common" });
  });
});
