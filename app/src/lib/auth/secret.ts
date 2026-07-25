/**
 * BETTER_AUTH_SECRET signs every session cookie. docker-compose.yml defaults it to a
 * placeholder that is published in this repository, so a deployment that never set it
 * would share a session-signing key with everyone who can read the repo — anyone could
 * forge a session for anyone. Refuse to boot in that state.
 *
 * Production only: the same default is what makes `docker compose up` work locally with
 * no .env, and that must keep working.
 */
export const PLACEHOLDER_AUTH_SECRET = "dev-only-placeholder-not-for-deployment";

export function assertAuthSecret(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== "production") return;
  if (env.BETTER_AUTH_SECRET !== PLACEHOLDER_AUTH_SECRET) return;
  throw new Error(
    "BETTER_AUTH_SECRET is still the development placeholder. Set it to a unique random " +
      "value (`openssl rand -base64 32`) before running with NODE_ENV=production — the " +
      "placeholder is published in this repository and anyone could forge sessions.",
  );
}
