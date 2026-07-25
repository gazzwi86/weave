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
    // would rot the baseline on its own schedule.
    mask: [page.locator("table td:nth-child(5)")],
  });
});

/*
 * Explore is deliberately absent: the force-directed layout settles somewhere
 * new on every load, so a pixel baseline of it can only ever be flaky.
 */
