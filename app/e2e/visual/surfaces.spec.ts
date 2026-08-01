import { expect, test } from "@playwright/test";

import { ACCOUNTS, restoreSession } from "../personas";

/*
 * Screenshot regression — a handful of key surfaces, not coverage. The point of
 * this file is that the mechanism works; surfaces get added as features land.
 *
 * ALWAYS inside the Linux container (`pnpm e2e:visual`). macOS and Linux hint
 * fonts differently, so a baseline captured on a Mac fails forever on CI and
 * vice versa. The guard below makes that impossible to do by accident.
 *
 * No `maxDiffPixelRatio`: captures come from a pinned container against a fixed
 * viewport, so a clean run diffs to exactly zero pixels. A 1% ratio on a
 * 1280x800 page tolerates ~10,000 changed pixels — measured, a heading
 * letter-spacing regression moves 965. That tolerance would have hidden it.
 */
test.skip(
  process.platform !== "linux",
  "Screenshots are only captured inside Linux — run `pnpm e2e:visual`.",
);

/*
 * Every workspace surface is behind src/proxy.ts now, so a screenshot taken with
 * no session is a screenshot of /sign-in. The architect's session is restored for
 * all three captures, including /sign-in itself — that route is public either
 * way and renders the same form, so one beforeEach beats a per-test opt-in.
 *
 * The topbar renders the SESSION's name, so the identity in these baselines is
 * whoever ACCOUNTS.architect is, not members.json's `you` row.
 */
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await restoreSession(page.context(), ACCOUNTS.architect.email);
});

test("sign-in", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page).toHaveScreenshot("sign-in.png");
});

test("glossary", async ({ page }) => {
  await page.goto("/glossary");
  await expect(page.getByText("Batch brew")).toBeVisible();
  await expect(page).toHaveScreenshot("glossary.png");
});

test("entities register", async ({ page }) => {
  await page.goto("/entities");
  await expect(page.getByRole("table", { name: "Entities" })).toBeVisible();
  await expect(page).toHaveScreenshot("entities.png", {
    // The UPDATED column renders relative times ("2h ago", "Yesterday"), which
    // would rot the baseline on its own schedule. Masked by column id, not by
    // position: this was `td:nth-child(5)` until the VIOLATIONS column landed in
    // front of it, at which point the mask covered STEWARD and left the relative
    // times bare — a baseline that would have rotted quietly.
    mask: [page.locator('table td[data-column="updated"]')],
  });
});

/*
 * THE DISABLED STATE IS A VISUAL CONTRACT. The three captures above are all the
 * architect's — Owner AND Steward — so none of them holds a permission-gated
 * control, and the 2026-07-29 "visible but disabled, with a reason" decision
 * would have no pixel baseline at all. This one is the Reader's glossary: the
 * "+ New term" button in its gated treatment (surface fill, `text-subtle` ink,
 * plain border — components.md's disabled row) with the visible reason beside
 * it. Its own context, because `beforeEach` restores the architect for the rest.
 *
 * SCOPED TO THE HEADER, not the page, and that is not a tolerance in disguise:
 * a full-page capture of this surface diffs 5-6 pixels run to run on the topbar
 * avatar's gradient edge and the search input's corner radius — ±1 per channel,
 * pure renderer anti-aliasing, measured over three consecutive runs and present
 * on the architect's captures too (they simply land under the 4-pixel budget).
 * Cropping to the element under test keeps the ZERO colour tolerance the other
 * three captures have while making this baseline about the gate and nothing
 * else. Anything that moves the button or its reason still fails.
 */
test("glossary — gated for a Reader", async ({ browser }) => {
  const context = await browser.newContext();
  await restoreSession(context, ACCOUNTS.engineer.email);
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/glossary");
  await expect(page.getByText("Batch brew")).toBeVisible();
  const newTerm = page.getByRole("button", { name: "+ New term" });
  await expect(newTerm).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("main header").first()).toHaveScreenshot(
    "glossary-gated.png",
  );
  await context.close();
});

/*
 * Explore is deliberately absent: the force-directed layout settles somewhere
 * new on every load, so a pixel baseline of it can only ever be flaky.
 */
