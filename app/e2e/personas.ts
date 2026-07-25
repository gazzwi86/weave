import { expect, type Page } from "@playwright/test";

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
 * ponytail: personas differ only by the seeded account they sign in as, because
 * the app has no RBAC yet — no middleware, and every workspace route is
 * reachable unauthenticated. When roles start gating surfaces, the permission
 * assertions belong here (one `cannotSee` per persona), not in each scenario.
 */

const SURFACES = {
  overview: { path: "/overview", nav: "Overview" },
  explore: { path: "/explore", nav: "Explore" },
  entities: { path: "/entities", nav: "Entities" },
  glossary: { path: "/glossary", nav: "Glossary" },
  versions: { path: "/versions", nav: "Versions & changes" },
} as const;

export type Surface = keyof typeof SURFACES;

export interface Persona {
  readonly page: Page;
  /** §3 name, used in test titles so a failure says who was blocked. */
  readonly label: string;
  readonly email: string;
  /** Sign in through the form and land in the workspace. */
  signsIn: () => Promise<void>;
  /** Jump straight to a surface by URL. */
  opens: (surface: Surface) => Promise<void>;
  /** Reach a surface the way a user does — through the sidebar. */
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
      // The sign-in screen is still the mock container: any password bar the
      // literal "wrong" is accepted and no session is created (.TASKS.md P3).
      await page.getByLabel("Password").fill("bellbird");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/overview$/);
    },

    opens: async (surface) => {
      await page.goto(SURFACES[surface].path);
      await expect(page.getByRole("main")).toBeVisible();
    },

    navigatesTo: async (surface) => {
      await page
        .getByRole("button", { name: SURFACES[surface].nav, exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`${SURFACES[surface].path}$`));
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
      await page
        .getByRole("row", { name: new RegExp(entity) })
        .first()
        .click();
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

/*
 * The seeded Bellbird members each persona signs in as. Seed data is owned by
 * another workstream and may change — if one of these accounts disappears the
 * sign-in scenario is the thing that fails, deliberately and visibly.
 */
export const asArchitect = (page: Page): Persona =>
  persona(page, "Enterprise architect / data steward", "gareth@bellbird.coffee");

export const asAnalyst = (page: Page): Persona =>
  persona(page, "Analyst / SME", "matty@bellbird.coffee");

export const asComplianceOfficer = (page: Page): Persona =>
  persona(page, "Compliance / risk officer", "shelley@bellbird.coffee");

// ponytail: the Bellbird seed has no engineering member, so Engineering borrows
// a reviewer account. Swap the email when the seed grows one.
export const asEngineer = (page: Page): Persona =>
  persona(page, "Engineering", "liam@bellbird.coffee");
