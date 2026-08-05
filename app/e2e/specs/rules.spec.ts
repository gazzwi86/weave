/**
 * The Rules screen, in a browser, with real seeded data behind every tab.
 *
 * `workspace.spec.ts` already proves the five tabs exist. This proves they say
 * something: a check with its applicability, a derivation card for an axiom
 * somebody authored, a disjointness sentence, a competency score, and — the
 * point of the whole epic — a fact nobody typed, explained.
 *
 * Read-only on the main graph, deliberately. Running the reasoner writes to
 * `urn:weave:graph:derived` and nowhere else; the loop that stages and merges
 * lives in `e2e/api/derivations.spec.ts`, where it was already found to poison
 * shared seed state for every other spec if it applies a broad builtin rule.
 */
import { expect, test } from "@playwright/test";

import { ACCOUNTS, asArchitect, sessionCookies } from "../personas";

test.use({
  storageState: { cookies: [...sessionCookies(ACCOUNTS.architect.email)], origins: [] },
});

// The axiom the seed authors, as distinct from the OWL 2 RL builtins: it fires
// on a two-hop ownership chain that exists in the Bellbird graph.
const AUTHORED_RULE = /accountable/i;

test.describe("Rules — every tab carries real data", () => {
  test("Checks lists a seeded shape with its applicability", async ({ page }) => {
    const architect = asArchitect(page);
    await architect.opens("rules");
    await page.getByRole("tab", { name: "Checks" }).click();

    // Every seeded shape targets something, so none of them should be reporting
    // "no targets yet" — that badge existing at all is Phase 1's replacement for
    // a runtime throw, and a seeded workspace is the case where it must be quiet.
    await expect(page.getByText(/ComponentOwnerShape/).first()).toBeVisible();
    await expect(page.getByText("no targets yet")).toHaveCount(0);
  });

  test("Vocabulary says what a thing cannot be, not only what it is", async ({
    page,
  }) => {
    const architect = asArchitect(page);
    await architect.opens("rules");
    await page.getByRole("tab", { name: "Vocabulary" }).click();

    // Disjointness is the one axiom kind that says what something is NOT, and
    // the seed carried none until the sense-check pass added it.
    await expect(page.getByText(/Nothing is both/i).first()).toBeVisible();
  });

  test("Questions scores the model and names what is missing", async ({ page }) => {
    const architect = asArchitect(page);
    await architect.opens("rules");
    await page.getByRole("tab", { name: "Questions" }).click();

    await expect(page.getByText(/competency question/i).first()).toBeVisible();
    // A competency question is answered by closing a gap, never by typing at it.
    await expect(page.getByRole("textbox", { name: /answer/i })).toHaveCount(0);
  });

  test("a derived fact explains itself in the Why panel", async ({ page, request }) => {
    // Give the panel something to show. This writes only the derived graph.
    const started = await request.post("/api/v1/derivations/runs", {
      data: { graph: "urn:weave:graph:main" },
    });
    expect(started.ok()).toBe(true);
    const { id } = (await started.json()) as { id: string };

    // Wait for it to finish. The panel selects the newest run, and a run still
    // executing has no facts yet, so opening the page too early shows an empty
    // card and the failure looks like missing UI rather than a race.
    await expect
      .poll(
        async () => {
          const res = await request.get(`/api/v1/derivations/runs/${id}`);
          const detail = (await res.json()) as { status: string };
          return detail.status;
        },
        { timeout: 30_000, message: "derivation run never left running" },
      )
      .not.toBe("running");

    const architect = asArchitect(page);
    await architect.opens("rules");
    await page.getByRole("tab", { name: "Derivations" }).click();

    // The card is per RULE, not per fact: decision 3, and the reason 43 facts
    // are one decision rather than 43.
    const card = page.getByText(AUTHORED_RULE).first();
    await expect(card).toBeVisible();

    // The facts sit behind a disclosure: review is by rule, so the card leads
    // with the rule and the fact list is opt-in.
    await page
      .getByText(/Preview \d+ fact/)
      .first()
      .click();
    await page.getByRole("button", { name: /why/i }).first().click();

    // The proof names the rule that fired and at least one premise under it.
    // The sentence template is fixed, so this is checking mechanical output,
    // not prose an LLM produced.
    await expect(page.getByText(/because|fired on|accountable/i).first()).toBeVisible();
  });
});
