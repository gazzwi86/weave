import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { asArchitect } from "../personas";

/**
 * The gate docs/standards/accessibility.md has claimed since 2026-06-30:
 * "WCAG 2.1 AA... a zero-violations axe-core CI gate." Before this file there
 * was no `@axe-core/*` dependency and no axe usage anywhere in the repo —
 * confirmed by grep (docs/risks.md item 19 / .TASKS.md item 7) — so the claim
 * had nothing backing it. This is that gate, run against the real running
 * stack the rest of e2e/ drives (no mocked DOM: axe-core needs real computed
 * styles and a real accessibility tree).
 *
 * Scope: the five authenticated §3 surfaces (e2e/personas.ts `SURFACES`) plus
 * sign-in, the one page every persona reaches before a session exists.
 * `serious`/`critical`/`moderate` impact, matching the doc's stated levels —
 * every violation found while building this gate was already at one of those
 * three, so narrowing further was never on the table.
 *
 * THE LAW (docs/risks.md, .think.md §10): report real findings, don't tune the
 * gate to green. Where a violation is a one-line, unambiguous fix within this
 * agent's file ownership, it is fixed here, in the same change as the gate.
 * Everything else stays a failing test — an honest gate that reports zero
 * failures by narrowing what it looks at is worse than no gate.
 */
const SURFACES = ["overview", "explore", "entities", "glossary", "versions"] as const;
const GATED_IMPACT = new Set(["critical", "serious", "moderate"]);

async function gatedViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations.filter((v) => GATED_IMPACT.has(v.impact ?? ""));
}

/** One violation, one line: enough to act on without opening the HTML report. */
function describe_(v: Awaited<ReturnType<typeof gatedViolations>>[number]): string {
  const targets = v.nodes
    .slice(0, 3)
    .map((n) => n.target.join(" "))
    .join(", ");
  return `[${String(v.impact)}] ${v.id}: ${v.help} — ${String(v.nodes.length)} node(s) (${targets})`;
}

test.describe("Accessibility gate — axe-core, zero violations at moderate+", () => {
  for (const surface of SURFACES) {
    test(`${surface} has no serious/critical/moderate axe violations`, async ({ page }) => {
      await asArchitect(page).opens(surface);
      const violations = await gatedViolations(page);
      expect(violations.map(describe_), `axe violations on /${surface}`).toEqual([]);
    });
  }

  test("sign-in has no serious/critical/moderate axe violations", async ({ page }) => {
    await page.goto("/sign-in");
    const violations = await gatedViolations(page);
    expect(violations.map(describe_), "axe violations on /sign-in").toEqual([]);
  });
});
