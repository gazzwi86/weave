import type { BetterAuthOptions } from "better-auth";

type SocialProviders = NonNullable<BetterAuthOptions["socialProviders"]>;

/**
 * Env → social providers, one provider at a time.
 *
 * A provider is offered only when BOTH halves of its credential pair are present.
 * Missing credentials are a supported install state, not an error: an operator who
 * runs Weave with no Google or Microsoft app registered still boots and still gets
 * email + password auth. Half-configured (id set, secret missing) is treated as
 * absent — better to hide the button than to render one that dead-ends at the IdP.
 */
export const socialProvidersFromEnv = (
  env: Readonly<Record<string, string | undefined>>,
): SocialProviders => {
  const providers: SocialProviders = {};

  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    providers.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    };
  }

  if (env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) {
    providers.microsoft = {
      clientId: env.MICROSOFT_CLIENT_ID,
      clientSecret: env.MICROSOFT_CLIENT_SECRET,
      // "common" = any Entra tenant + personal accounts. A single-tenant install
      // pins its own directory id here (.SPEC.md §7: one tenant per deployment).
      tenantId: env.MICROSOFT_TENANT_ID ?? "common",
    };
  }

  return providers;
};
