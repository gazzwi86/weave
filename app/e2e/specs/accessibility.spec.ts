import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { ACCOUNTS, asAnalyst, asArchitect, restoreSession } from "../personas";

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
  /*
   * Reduced motion, for the same reason e2e/visual/surfaces.spec.ts uses it:
   * axe samples computed style once, and the auth shell's nested entrance
   * animations (`fade-in` on the backdrop × `pop-in` on the card) multiply to
   * ~0.55 effective opacity while they run. Sampled mid-flight, that reported
   * 7 phantom `color-contrast` nodes on /sign-in — `--color-text-muted` at
   * 2.67:1 — that do not exist once the page settles (measured: re-running the
   * same check after a 2s wait leaves exactly 1 node). Both animations declare
   * `motion-reduce:animate-none`, so this pins the *resting* state, which is
   * what 1.4.3 is about; it suppresses no real finding. Anything that fails at
   * rest still fails here.
   */
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const surface of SURFACES) {
    test(`${surface} has no serious/critical/moderate axe violations`, async ({
      page,
    }) => {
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

/*
 * THE GATE ABOVE CANNOT SEE THE PERMISSION GATE. Every surface there is opened
 * as the architect — Owner AND Steward — so no control is disabled for them, and
 * the disabled states the 2026-07-29 RBAC decision introduced would go
 * unexamined. Everything below runs as a READER, the role for which every write
 * control on every surface is gated. The six tests above are untouched.
 *
 * WHY THE AXE SWEEP COVERS TWO SURFACES AND THE CONTROL CHECK COVERS SIX.
 * /versions and /glossary are the two gated surfaces this file already asserts
 * at zero, so a Reader pass over them is a like-for-like comparison and stays at
 * zero. /wiki, /governance, /interviews and /settings/members have NEVER been in
 * this gate, and measuring them found violations that are already there for the
 * OWNER, i.e. nothing to do with permissions — measured 2026-07-29:
 *
 *   /wiki              color-contrast ×1, landmark-no-duplicate-banner ×1, landmark-unique ×2
 *   /governance        color-contrast ×4, nested-interactive ×5   (RuleRow: buttons inside role="button")
 *   /interviews        color-contrast ×1, landmark-one-main ×1, landmark-no-duplicate-banner ×1,
 *                      landmark-unique ×1, region ×2              (the template has no <main>)
 *   /settings/members  color-contrast ×6                          (FilterBar `opacity-[.38]` chips at 1.81,
 *                                                                  text-subtle on --color-hover at 3.97)
 *
 * Turning those four on would fail this gate for reasons no permission change
 * can fix, so what runs there instead is the property THIS change owns, on every
 * gated control: focusable, not `disabled`, and carrying its reason as an
 * accessible description. The four surfaces are a real finding, reported, not
 * silently dropped — they belong to whoever owns those templates' landmarks and
 * the `opacity-[.38]` chip treatment.
 */
const READER_AXE_SURFACES = ["/versions", "/glossary"] as const;

const GATED_SURFACES = [
  "/versions",
  "/glossary",
  "/wiki",
  "/governance?tab=rules",
  "/interviews",
  "/settings/members",
] as const;

test.describe("Accessibility gate — permission-gated controls (Reader)", () => {
  test.beforeEach(async ({ page, context }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    // liam is `reader` in Better Auth's member table (app/seed): the row of the
    // matrix that may read everything and write nothing.
    await restoreSession(context, ACCOUNTS.engineer.email);
  });

  for (const route of READER_AXE_SURFACES) {
    test(`${route} has no serious/critical/moderate axe violations for a Reader`, async ({
      page,
    }) => {
      await page.goto(route);
      await expect(page.getByRole("main")).toBeVisible();
      const violations = await gatedViolations(page);
      expect(violations.map(describe_), `axe violations on ${route}`).toEqual([]);
    });
  }

  /*
   * THE REGRESSION THIS CHANGE EXISTS TO PREVENT, on every gated control of every
   * gated surface. `disabled` would take each of these out of the tab order and
   * take its explanation with it — a hover-only tooltip no keyboard or screen
   * reader can reach. So: `aria-disabled`, still focusable, reason in the
   * accessible description and therefore as real text on the page.
   */
  for (const route of GATED_SURFACES) {
    test(`every gated control on ${route} is focusable and says why`, async ({
      page,
    }) => {
      await page.goto(route);
      await page.waitForLoadState("networkidle");

      /*
       * ONE round trip, not one per control. /wiki gates 21 of them (New page
       * plus a Scaffold per uncovered entity); a Playwright call per assertion
       * per control took ~3s and went flaky under the parallel run. The whole
       * answer is computable inside the page, so it is computed there.
       */
      const report = await page.evaluate(() =>
        [...document.querySelectorAll('[aria-disabled="true"]')].map((el) => {
          const control = el as HTMLButtonElement | HTMLSelectElement;
          const id = el.getAttribute("aria-describedby");
          const note = id === null ? null : document.getElementById(id);
          control.focus();
          return {
            name: (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 40),
            // `disabled` would take the control out of the tab order and its
            // reason with it — the WCAG regression this change exists to avoid.
            usesDisabledAttribute: control.disabled,
            focused: document.activeElement === el,
            // The reason must be REAL, VISIBLE text — never a title attribute.
            reason: note === null ? "" : note.textContent.trim(),
            reasonVisible: note !== null && note.offsetParent !== null,
          };
        }),
      );

      expect(
        report.length,
        `${route} should gate at least one control for a Reader`,
      ).toBeGreaterThan(0);
      expect(
        report.filter((r) => r.usesDisabledAttribute).map((r) => r.name),
        `${route}: gated controls must not use the disabled attribute`,
      ).toEqual([]);
      expect(
        report.filter((r) => !r.focused).map((r) => r.name),
        `${route}: every gated control must be focusable`,
      ).toEqual([]);
      expect(
        report.filter((r) => r.reason === "" || !r.reasonVisible).map((r) => r.name),
        `${route}: every gated control must point at a visible reason`,
      ).toEqual([]);
    });
  }
});

test.describe("Accessibility gate — permission-gated controls (Contributor)", () => {
  test("versions gates merge and publish but not staging, with no axe violations", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    // matty is `contributor`: stages changes, does not merge or publish.
    await asAnalyst(page).opens("versions");
    await expect(
      page.getByRole("button", { name: "Review & publish draft" }),
    ).toHaveAttribute("aria-disabled", "true");
    await expect(
      page.getByRole("button", { name: "Start a change proposal" }),
    ).not.toHaveAttribute("aria-disabled", "true");
    const violations = await gatedViolations(page);
    expect(violations.map(describe_), "axe violations on /versions").toEqual([]);
  });
});
