import { expect, test } from "@playwright/test";

import { asAnalyst, asArchitect, asComplianceOfficer, asEngineer } from "../personas";

/*
 * First slice of behavioural scenarios — only what the app can actually do
 * today. Cases get added alongside each feature as the store swap lands; this
 * file is not meant to be comprehensive.
 *
 * Deliberately absent:
 * - "Search Around" (.SPEC.md §5) — the gesture is specified but not built;
 *   nothing in src/ implements it.
 * - clicking a node on the Explore canvas — headless Chromium has no WebGL,
 *   so the 3D scene never paints here; the no-WebGL fallback render is
 *   asserted instead.
 *
 * These scenarios read seeded Bellbird data (43 entities, the "Menu refresh Q3"
 * proposal, the "Batch brew" glossary term). Seed content is owned elsewhere;
 * if it changes, these titles are where it shows up.
 */

test.describe("Signing in", () => {
  test("the architect signs in and lands in the workspace", async ({ page }) => {
    const architect = asArchitect(page);

    await architect.signsIn();

    // Explore is the landing page, and the shell around it proves the session
    // took. The workspace NAME is not chrome today — it renders in Overview's
    // subtitle only — so asserting it here would test the old landing page.
    await architect.sees("Explore");
    await architect.sees("Constitution");
  });

  test("a wrong password is refused and the workspace stays shut", async ({ page }) => {
    const architect = asArchitect(page);

    await page.goto("/sign-in");
    await page.getByLabel("Work email").fill(architect.email);
    await page.getByLabel("Password").fill("wrong");
    await page.getByRole("button", { name: "Sign in" }).click();

    // The mock's authored copy ("That password doesn't match this account.") is
    // gone: the form now shows Better Auth's own message, which is deliberately
    // vague about WHICH half was wrong so it cannot be used to enumerate
    // addresses. Assert the real one.
    await architect.sees("Invalid email or password");
    await expect(page).toHaveURL(/\/sign-in$/);

    // "stays shut" is about more than the error text — no session was created, so
    // src/proxy.ts still turns a workspace URL away.
    await page.goto("/overview");
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});

test.describe("Browsing the model", () => {
  test("the architect pages through the entity register", async ({ page }) => {
    const architect = asArchitect(page);
    await architect.opens("entities");

    // The total is derived from the data, not hardcoded in the UI — read it off
    // the summary rather than asserting a seed-specific number.
    const summary = page.getByText(/Showing \d+–\d+ of \d+/);
    await expect(summary).toBeVisible();
    const firstPage = await summary.innerText();

    await architect.goesToPage(2);

    await expect(summary).not.toHaveText(firstPage);
    await expect(page.getByRole("table", { name: "Entities" })).toBeVisible();
  });

  test("the architect inspects an entity and sees its typed relations", async ({
    page,
  }) => {
    const architect = asArchitect(page);
    await architect.opens("entities");

    await architect.inspects("Order placed");

    // "Relationships" is the inspector's own section heading. The looser
    // "Relations" also matched the topbar's relations count (getByText is
    // case-insensitive), and that label is hidden below 2xl — so the loose
    // version asserted the header, not the inspector.
    await architect.sees("Relationships");
    await expect(page.getByRole("button", { name: "View on canvas" })).toBeEnabled();
  });

  test("the engineer reaches Explore from the sidebar and the canvas renders", async ({
    page,
  }) => {
    const engineer = asEngineer(page);
    await engineer.opens("overview");

    await engineer.navigatesTo("explore");

    // The 3D strata view is the only canvas. Under `navigator.webdriver`
    // Graph3D skips WebGL entirely and renders the flat StrataFallback, so
    // assert its node chips are actually visible rather than a pixel of a scene.
    await expect(page.locator('[aria-label="3D strata view"]')).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Order placed —/ }).first(),
    ).toBeVisible();
    await engineer.sees("Relates-to");
  });
});

test.describe("Governance surfaces", () => {
  test("the analyst searches the glossary and the term list narrows", async ({
    page,
  }) => {
    const analyst = asAnalyst(page);
    await analyst.opens("glossary");

    const rows = page.getByRole("row");
    const before = await rows.count();
    await analyst.searchesFor("brew");

    await expect(rows).not.toHaveCount(before);
    await analyst.sees("Batch brew");
  });

  test("the compliance officer opens a proposal and reads its staged changes", async ({
    page,
  }) => {
    const officer = asComplianceOfficer(page);
    await officer.opens("versions");

    await officer.opensProposal("Menu refresh Q3");

    // The reviewable unit is one entity per change, tagged ADD / MOD / DEL.
    await officer.sees("ADD");
    await officer.sees("MOD");
    await expect(page.getByRole("button", { name: "Merge into main" })).toBeVisible();
  });

  // Rules (Phase 3a) — replaced the deleted /governance page; the five tabs are
  // Statements, Checks, Derivations, Vocabulary, Questions, Statements default.
  test("the architect reaches Rules from the sidebar and sees five tabs", async ({
    page,
  }) => {
    const architect = asArchitect(page);
    await architect.opens("overview");

    await architect.navigatesTo("rules");

    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(5);
    await expect(
      page.getByRole("tab", { name: "Statements", selected: true }),
    ).toBeVisible();
    for (const label of ["Checks", "Derivations", "Vocabulary", "Questions"])
      await expect(page.getByRole("tab", { name: label })).toBeVisible();
  });
});
