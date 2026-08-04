import { expect, type BrowserContext, type Page } from "@playwright/test";

/**
 * Persona helpers — the §3 personas as a *thin* wrapper over Playwright, so a
 * scenario reads like Given/When/Then without a step-definition layer between
 * the words and the code:
 *
 *     const architect = asArchitect(page);
 *     await architect.signsIn();
 *     await architect.opens("entities");
 *     await architect.inspects("PCI-DSS compliance");
 *
 * Each call is its own `await` rather than a `.opensX().inspects()` dot-chain:
 * the chain needs a promise queue, and a queue puts the stack trace of every
 * failure inside the queue runner instead of on the line that broke.
 *
 * ponytail: personas differ only by the account they sign in as, because the app
 * has no RBAC yet — src/proxy.ts gates every workspace route on a session, but it
 * asks only whether there IS one, never whose. When roles start gating surfaces,
 * the permission assertions belong here (one `cannotSee` per persona), not in
 * each scenario.
 */

/*
 * Each surface carries its URL as a LITERAL regex rather than building one from
 * `path`: `new RegExp(variable)` is a semgrep finding (ReDoS on a non-literal
 * pattern) and the suite treats any finding as a gate failure. The literal is
 * also what `toHaveURL` wants — a string argument there is full-URL equality,
 * which would break the moment a surface grows a query string.
 */
const SURFACES = {
  overview: { path: "/overview", nav: "Overview", url: /\/overview$/ },
  explore: { path: "/explore", nav: "Explore", url: /\/explore$/ },
  entities: { path: "/entities", nav: "Entities", url: /\/entities$/ },
  glossary: { path: "/glossary", nav: "Glossary", url: /\/glossary$/ },
  versions: { path: "/versions", nav: "Versions & changes", url: /\/versions$/ },
  // Rules (Phase 3a) — replaced the deleted /governance page; code/table/tool
  // names still say "axiom" (documented in AxiomsTemplate.tsx's header).
  rules: { path: "/rules", nav: "Rules", url: /\/rules$/ },
} as const;

export type Surface = keyof typeof SURFACES;

/*
 * The persona accounts.
 *
 * They are created by e2e/preflight.ts against the running app's Better Auth
 * sign-up endpoint, NOT by app/scripts/seed.mjs. Better Auth owns `user` and
 * `account` and hashes passwords itself, so the only honest ways to make an
 * account are its HTTP API or its server API — and the seed can reach neither
 * cheaply. It runs as its own container stage that carries `src/lib/db` and
 * nothing else (app/Dockerfile), it has no BETTER_AUTH_SECRET, it runs BEFORE
 * the app is up so there is no HTTP endpoint to call, and scripts/ts-resolve.mjs
 * cannot resolve the `@/…` aliases that src/lib/auth/index.ts imports through.
 * That is four changes across compose, the Dockerfile and the module resolver to
 * move ~15 lines of preflight somewhere less convenient.
 *
 * Cost of this choice, stated plainly: a freshly seeded database has no
 * signed-in-able account until the E2E suite has run once. `pnpm e2e` creates
 * them idempotently on every run, so that is a property of hand-poking the app,
 * not of the tests.
 *
 * Emails match app/seed/data/members.json so the topbar identity a signed-in
 * persona sees is the same person the seeded workspace data attributes work to.
 */
export const ACCOUNTS = {
  architect: { email: "gareth@bellbird.coffee", name: "Gareth Williams" },
  analyst: { email: "matty@bellbird.coffee", name: "Matty Young" },
  compliance: { email: "shelley@bellbird.coffee", name: "Shelley Hamer" },
  // ponytail: the Bellbird seed has no engineering member, so Engineering
  // borrows the accounts member. Swap the email when the seed grows one.
  engineer: { email: "liam@bellbird.coffee", name: "Liam Chapman" },
} as const;

/*
 * One password for every persona. Hard-coded on purpose, and the lint rule below
 * is suppressed rather than worked around: these accounts exist only in a local
 * compose database that `pnpm migrate --reset` throws away, and a literal here is
 * what makes `pnpm e2e` work on a clean checkout with no secret to distribute.
 * E2E_PASSWORD overrides it if a deployment ever runs the suite somewhere real.
 */
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- test fixture, see above
export const PERSONA_PASSWORD = process.env.E2E_PASSWORD ?? "bellbird-e2e-persona";

/**
 * Hand a context the session preflight already obtained for `email`.
 *
 * Signing in through the form seven times costs ~2s each and re-tests the same
 * code path the "signs in" scenario owns; Playwright's answer to that is a
 * storageState captured once. Preflight captures one per persona and passes them
 * through the environment rather than files — worker processes inherit it, and
 * `pnpm e2e:visual` runs the same setup as root inside a container, where a
 * written file would come back owned by root.
 */
// Derived from storageState, not addCookies: Playwright's two cookie shapes differ —
// addCookies accepts optional domain/path, storageState requires them — and only the
// stricter one is assignable to both. Typing this from addCookies made the api project's
// `storageState: { cookies }` a type error that no gate was running to catch.
type Cookies = Awaited<ReturnType<BrowserContext["storageState"]>>["cookies"];

/**
 * The cookies preflight captured for `email`, or `[]` if there are none yet.
 *
 * Non-throwing on purpose, unlike `restoreSession`: this is read at module scope
 * by e2e/api/contracts.spec.ts to build a `storageState`, and Playwright loads
 * test files once in the main process to collect them — BEFORE globalSetup has
 * run and put anything in E2E_SESSIONS. Throwing there would abort collection.
 * The worker re-loads the file after globalSetup with the environment inherited,
 * so the workers see the real cookies; and if they somehow did not, an empty jar
 * fails loudly as the 401s this file exists to prevent.
 */
export const sessionCookies = (email: string): Cookies =>
  (JSON.parse(process.env.E2E_SESSIONS ?? "{}") as Record<string, Cookies | undefined>)[
    email
  ] ?? [];

export async function restoreSession(
  context: BrowserContext,
  email: string,
): Promise<void> {
  const cookies = sessionCookies(email);
  if (cookies.length === 0) {
    throw new Error(
      `No captured session for ${email}. e2e/preflight.ts creates one per persona — ` +
        `run the suite through \`pnpm e2e\` rather than a bare \`playwright test\`.`,
    );
  }
  await context.addCookies(cookies);
}

export interface Persona {
  readonly page: Page;
  /** §3 name, used in test titles so a failure says who was blocked. */
  readonly label: string;
  readonly email: string;
  /** Sign in through the form and land in the workspace. */
  signsIn: () => Promise<void>;
  /** Jump straight to a surface by URL. */
  opens: (surface: Surface) => Promise<void>;
  /**
   * Reach a surface the way a user does — through the sidebar. Assumes the
   * persona is already in the workspace: `opens` or `signsIn` comes first,
   * because the sidebar only exists behind a session.
   */
  navigatesTo: (surface: Surface) => Promise<void>;
  /** Type into the surface's search box (entities, glossary, …). */
  searchesFor: (text: string) => Promise<void>;
  /** Click a page number in the table's pagination strip. */
  goesToPage: (n: number) => Promise<void>;
  /** Click a table row and wait for the inspector to fill. */
  inspects: (entity: string) => Promise<void>;
  /** Expand a proposal card to reveal its per-entity ADD/MOD/DEL changes. */
  opensProposal: (name: string) => Promise<void>;
  /** Assert something is on screen. */
  sees: (text: string | RegExp) => Promise<void>;
}

function persona(page: Page, label: string, email: string): Persona {
  return {
    page,
    label,
    email,

    signsIn: async () => {
      await page.goto("/sign-in");
      await page.getByLabel("Work email").fill(email);
      await page.getByLabel("Password").fill(PERSONA_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/explore$/);
    },

    // Jumping to a URL is what a signed-in person with a bookmark does, so this
    // hands the context the persona's session first — src/proxy.ts 307s anyone
    // else to /sign-in. The form itself is exercised by `signsIn`, which the
    // "Signing in" scenarios call and this one deliberately does not.
    opens: async (surface) => {
      await restoreSession(page.context(), email);
      await page.goto(SURFACES[surface].path);
      await expect(page.getByRole("main")).toBeVisible();
    },

    navigatesTo: async (surface) => {
      await page
        .getByRole("button", { name: SURFACES[surface].nav, exact: true })
        .click();
      await expect(page).toHaveURL(SURFACES[surface].url);
    },

    searchesFor: async (text) => {
      await page.getByRole("searchbox").fill(text);
    },

    goesToPage: async (n) => {
      const pagination = page.getByRole("navigation", { name: "Pagination" });
      await pagination.getByRole("button", { name: String(n), exact: true }).click();
      await expect(
        pagination.getByRole("button", { name: String(n), exact: true }),
      ).toHaveAttribute("aria-current", "page");
    },

    inspects: async (entity) => {
      // A plain string, not `new RegExp(entity)`: `name` already matches on a
      // case-insensitive substring of the row's accessible name, which is what
      // the regex was doing, and a non-literal RegExp is a semgrep finding.
      await page.getByRole("row", { name: entity }).first().click();
      await expect(page.getByRole("button", { name: "View on canvas" })).toBeVisible();
    },

    opensProposal: async (name) => {
      await page.getByText(name, { exact: true }).first().click();
      await expect(page.getByRole("button", { name: "Triple diff" })).toBeVisible();
    },

    sees: async (text) => {
      await expect(page.getByText(text).first()).toBeVisible();
    },
  };
}

/* The §3 personas, each bound to one of the ACCOUNTS above. */
export const asArchitect = (page: Page): Persona =>
  persona(page, "Enterprise architect / data steward", ACCOUNTS.architect.email);

export const asAnalyst = (page: Page): Persona =>
  persona(page, "Analyst / SME", ACCOUNTS.analyst.email);

export const asComplianceOfficer = (page: Page): Persona =>
  persona(page, "Compliance / risk officer", ACCOUNTS.compliance.email);

export const asEngineer = (page: Page): Persona =>
  persona(page, "Engineering", ACCOUNTS.engineer.email);
