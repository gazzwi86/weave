import { BASE_URL } from "./env";

interface HealthBody {
  status?: string;
  chaos?: { mode?: string };
}

/**
 * Global setup — two gates, both failing with a sentence rather than a wall of
 * Playwright timeouts:
 *
 * 1. the stack is up (otherwise every spec times out identically and says nothing);
 * 2. chaos injection is OFF — .SPEC.md §8 is explicit that it must not be enabled
 *    during functional/integration runs, and a 1% injected 504 is indistinguishable
 *    from a real regression at 3am.
 */
export default async function preflight(): Promise<void> {
  const url = `${BASE_URL}/api/v1/health`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch (cause) {
    throw new Error(
      `Weave stack unreachable at ${BASE_URL}. Start it with \`docker compose up -d\` ` +
        `from the repo root, or point E2E_BASE_URL somewhere else.`,
      { cause },
    );
  }
  if (!res.ok) {
    throw new Error(`${url} returned ${String(res.status)} — the stack is not healthy.`);
  }
  const body = (await res.json()) as HealthBody;
  const mode = body.chaos?.mode ?? "unknown";
  if (mode !== "off") {
    throw new Error(
      `Chaos injection is '${mode}'. .SPEC.md §8 forbids chaos during functional runs — ` +
        `restart the app with CHAOS=off before running the suite.`,
    );
  }
}
