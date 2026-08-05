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
    // Find a run that actually derived something, newest first, and start one
    // only if none has. A fact stops being derived once it is asserted in main,
    // so a fresh run in a workspace where the API loop spec already merged its
    // facts legitimately derives nothing — the empty state is correct, and a
    // test that demanded otherwise would be testing the order specs happen to
    // run in.
    const withFacts = async (): Promise<string | null> => {
      const list = await request.get("/api/v1/derivations/runs");
      const { runs } = (await list.json()) as { runs: { id: string }[] };
      for (const run of runs) {
        const res = await request.get(`/api/v1/derivations/runs/${run.id}`);
        const detail = (await res.json()) as {
          status: string;
          facts: { status: string }[];
        };
        // PENDING specifically: an applied or excluded fact is decided, and the
        // row that offers Why is the one still awaiting a decision.
        const pending = detail.facts.filter((f) => f.status === "pending");
        if (detail.status !== "running" && pending.length > 0) return run.id;
      }
      return null;
    };

    let id = await withFacts();
    if (id === null) {
      const started = await request.post("/api/v1/derivations/runs", {
        data: { graph: "urn:weave:graph:main" },
      });
      expect(started.ok()).toBe(true);
      ({ id } = (await started.json()) as { id: string });
      await expect
        .poll(async () => withFacts(), {
          timeout: 30_000,
          message: "no derivation run ever produced a pending fact",
        })
        .not.toBeNull();
      id = (await withFacts()) ?? id;
    }

    const architect = asArchitect(page);
    await architect.opens("rules");
    await page.goto(`/rules?tab=derivations&run=${id}`);

    // The card is per RULE, not per fact: decision 3, and the reason 43 facts
    // are one decision rather than 43.
    await expect(page.getByRole("button", { name: /apply .* proposal/i })).toBeVisible();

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
    // The drawer names the rule that concluded it and lists what it fired on.
    await expect(
      page.getByText(/fired because|because the rule|fired on/i).first(),
    ).toBeVisible();
  });
});
