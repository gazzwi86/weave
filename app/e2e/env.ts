/**
 * Where the E2E suite points. There is no dev-server fixture and no mocked
 * backend: these tests drive the *running* compose stack (.TASKS.md, testing
 * strategy) — a mocked response cannot catch a broken query or migration.
 *
 * Host default is 3001 because an unrelated process owns 3000 on the dev
 * machine; inside the Linux container the runner sets `http://app:3000`.
 */
export const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3001";
