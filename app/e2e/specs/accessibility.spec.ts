import { createServer, type Server } from "node:http";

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

  /*
   * THE FOUR SURFACES THE 2026-07-29 MEASUREMENT LEFT OUT, now fixed and gated
   * (2026-07-30). They failed for the OWNER, so nothing about them was a
   * permission finding; the causes were a `role="button"` row containing
   * buttons (RuleRow), two templates rooted in a `<div>` instead of a `<main>`,
   * and three contrast treatments (`opacity-[.38]` chips, a 12% danger tint, a
   * kind hue used as small text on `bg-overlay`). The measured before-numbers,
   * and the two that had already closed on their own, are recorded below.
   *
   * Routes rather than `Surface` keys: none of the four is in e2e/personas.ts
   * `SURFACES`, and /governance needs its query string to land on the Rules tab
   * — the tab RuleRow lives on, and the only one where nested-interactive could
   * ever have been found.
   */
  const OWNER_AXE_ROUTES = [
    "/wiki",
    "/governance?tab=rules",
    // Rules (Phase 3a) — the real route now; /governance?tab=rules above stays
    // only as a redirect-chain regression check.
    "/rules",
    "/interviews",
    "/settings/members",
    "/settings/models",
    // Landed 2026-07-31. Each is a real surface an Owner reaches, and each was
    // built or rebuilt that day, so none of them had ever met axe.
    "/insights",
    "/import",
    "/types",
    "/notifications",
    "/settings",
    "/settings/notifications",
    // /ask (2026-08-04): gained a live-updating region (AskActivityView, a
    // streamed query preview) that the earlier sweeps never had a route for.
    // This test covers its RESTING state — the first example auto-runs on
    // load, so by the time `networkidle` settles the page is a real answer,
    // not an empty shell. The streaming state itself gets its own test below,
    // because axe here would never see it: the panel opens, runs and settles
    // well before a `page.goto` + `networkidle` wait ever gets a look in.
    "/ask",
  ] as const;

  for (const route of OWNER_AXE_ROUTES) {
    test(`${route} has no serious/critical/moderate axe violations`, async ({
      page,
      context,
    }) => {
      await restoreSession(context, ACCOUNTS.architect.email);
      await page.goto(route);
      await expect(page.getByRole("main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      const violations = await gatedViolations(page);
      expect(violations.map(describe_), `axe violations on ${route}`).toEqual([]);
    });
  }
});

/*
 * THE GATE ABOVE CANNOT SEE THE PERMISSION GATE. Every surface there is opened as
 * the architect, who is `owner` — the top of the rank, so no control is disabled
 * for them, and the disabled states the 2026-07-29 RBAC decision introduced would
 * go unexamined. (This said "Owner AND Steward" while `owner,steward` was the
 * bootstrap grant; the rank collapse in 8cd2ce6 made that pair vestigial and the
 * live member row reads `owner`.) Everything below runs as a READER, the role for
 * which every write control on every surface is gated. The tests above are
 * untouched.
 *
 * WHY THE READER AXE SWEEP COVERS TWO SURFACES AND THE CONTROL CHECK COVERS SIX.
 * /versions and /glossary are gated surfaces the Owner sweep already asserts at
 * zero, so a Reader pass over them is a like-for-like comparison — it isolates
 * the *disabled treatment* as the only variable. The control check below covers
 * all six gated surfaces because that property is cheap and per-control.
 *
 * The other four surfaces are now in the OWNER sweep above (2026-07-30). They
 * used to be excluded because measuring them found real violations that had
 * nothing to do with permissions — this is the record of what those were, kept so
 * the reason for each fix outlives the fix. Measured 2026-07-30, Owner, against an
 * image built from HEAD before any of it was touched:
 *
 *   /wiki              landmark-no-duplicate-banner ×1, landmark-unique ×2
 *   /governance        color-contrast ×4 — SeverityBadge `bg-danger/12` at 4.4:1 ×3,
 *                      kind hue #3272FB on `bg-overlay` at 3.72:1 ×1 —
 *                      nested-interactive ×5 (RuleRow: buttons inside role="button")
 *   /interviews        landmark-one-main ×1, landmark-no-duplicate-banner ×1,
 *                      landmark-unique ×1, region ×2   (the template had no <main>)
 *   /settings/members  color-contrast ×5 (KChip `opacity-[.38]` at 1.81:1)
 *
 * THREE NODES IN THE 2026-07-29 NUMBERS ARE NOT IN THE 2026-07-30 ONES, stated
 * rather than quietly absorbed: the `color-contrast ×1` logged then for /wiki and
 * for /interviews, and the 6th /settings/members node ("text-subtle on
 * --color-hover at 3.97"). They were already gone when this change began. The
 * 07-29 pass was taken against a container ~18h stale, so the honest statement is
 * that they closed in a commit landed between the two measurements and THIS CHANGE
 * DID NOT IDENTIFY WHICH. Not the `--color-text-subtle` lift, which is the obvious
 * suspect and is ruled out: `git log -S"7a8598" -- src/ui/tokens.css` puts it in
 * 7719bfb on 2026-07-26, three days before the numbers that still showed the
 * nodes. Nothing here suppressed them — this gate's scope only ever grew.
 */
const READER_AXE_SURFACES = ["/versions", "/glossary"] as const;

const GATED_SURFACES = [
  "/versions",
  "/glossary",
  "/wiki",
  "/governance?tab=rules",
  "/rules",
  "/interviews",
  "/settings/members",
  "/settings/models",
  // Gained disabled-with-reason controls on 2026-07-31: type writes, workspace
  // identity, and the AI surfaces the no-key gate now disables with a stated
  // reason rather than letting someone click into a refusal.
  "/types",
  "/settings",
  "/insights",
  // /ask deliberately NOT here — see the dedicated test below for why.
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
      page.getByRole("button", { name: "Review & publish changeset" }),
    ).toHaveAttribute("aria-disabled", "true");
    await expect(
      page.getByRole("button", { name: "Start a change proposal" }),
    ).not.toHaveAttribute("aria-disabled", "true");
    const violations = await gatedViolations(page);
    expect(violations.map(describe_), "axe violations on /versions").toEqual([]);
  });
});

/*
 * WHY /ask ISN'T IN GATED_SURFACES ABOVE. Every other route there has at least
 * one control the role matrix actually disables. `/ask` never does:
 * permissions.ts's own `Capability["ask"]` doc comment says the current rank
 * has no role that blocks `graph:read`, so `GATE_REASONS.ask` never renders —
 * confirmed here rather than taken on faith, because a Reader run against the
 * real seeded stack (seed/data/models.json ships Anthropic `status:
 * "connected"`, so the workspace-wide no-key precondition `withKeyGate` merges
 * in is also never live) hits zero `[aria-disabled="true"]` nodes on /ask,
 * which is exactly what `GATED_SURFACES`'s "should gate at least one control"
 * assertion refuses to accept. The honest test for this route is the inverse
 * of every other one: prove the control stays LIVE for the role with the
 * fewest permissions, not that it gates.
 */
test.describe("Accessibility gate — permission-gated controls (Reader) — /ask", () => {
  test("a Reader may ask a question — Capability['ask'] never gates it — no axe violations", async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await restoreSession(context, ACCOUNTS.engineer.email);
    await page.goto("/ask");
    await expect(page.getByRole("main")).toBeVisible();
    await page.waitForLoadState("networkidle");

    await expect(page.getByLabel("Ask a question in plain language")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(
      page.getByRole("main").getByRole("button", { name: "Ask", exact: true }),
    ).not.toHaveAttribute("aria-disabled", "true");

    const violations = await gatedViolations(page);
    expect(violations.map(describe_), "axe violations on /ask for a Reader").toEqual([]);
  });
});

/*
 * THE KEYBOARD PROOF FOR THE ONE INTERACTION CHANGE THIS GATE CAUSED.
 * `nested-interactive` on /governance was not cosmetic: the rule row was itself a
 * `role="button"` with the Edit and Retire buttons INSIDE it, which is exactly the
 * shape assistive tech cannot resolve — the row announces as one button and its
 * two controls are unreachable through its own semantics. The fix makes the
 * disclosure a real <button> and the two actions its siblings, so this test drives
 * the row the way a keyboard user does and asserts all three things still hold:
 * the row toggles from the keyboard, its detail panel opens, and Edit and Retire
 * are the very next two tab stops. An axe rule going quiet is not proof of that;
 * only tabbing is.
 */
test.describe("Accessibility — governance rule rows work from the keyboard", () => {
  test("a rule row toggles on Enter and its Edit/Retire actions are the next tab stops", async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await restoreSession(context, ACCOUNTS.architect.email);
    await page.goto("/governance?tab=rules");
    await page.waitForLoadState("networkidle");

    /*
     * ComponentOwnerShape rather than the first row: it is the one shape in the
     * Bellbird seed with real sh:ValidationResults (6), so its expanded panel
     * carries the per-result actions and there is something to prove opened. The
     * name is anchored with `^` because "Edit ComponentOwnerShape" and "Retire
     * ComponentOwnerShape" are now BUTTONS IN THEIR OWN RIGHT — which is the whole
     * point of the change, and would make an unanchored match ambiguous.
     */
    const row = page.getByRole("button", { name: /^ComponentOwnerShape/ });
    await expect(row).toHaveAttribute("aria-expanded", "false");

    await row.focus();
    await expect(row).toBeFocused();
    await page.keyboard.press("Enter");

    // The row action itself: expanded state announced, panel actually rendered.
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: "Fix with AI" }).first()).toBeVisible();

    // …and the nested controls are still reachable, in reading order, from the row.
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Edit ComponentOwnerShape" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Retire ComponentOwnerShape" }),
    ).toBeFocused();

    // Space closes it again, which a `role="button"` div only ever had by hand.
    await row.focus();
    await page.keyboard.press(" ");
    await expect(row).toHaveAttribute("aria-expanded", "false");
  });
});

/**
 * A real local server, streaming a real response — not `route.fulfill`.
 * `route.fulfill` can only ever hand the browser a complete response in one
 * shot; the `phase`/`token` events and the end of the stream would then arrive
 * in the same tick, so the client would race straight past "generating" to
 * "the stream ended before the query finished" and axe would never see the
 * mid-stream DOM at all. Holding a real HTTP connection open (`res.write`,
 * then never `res.end`, until the test's own `server.close()`) is what makes
 * "mid-stream" a real, waitable state instead of a timing accident.
 */
function startMockAskStream(): Promise<{ port: number; server: Server }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "content-type, accept",
        });
        res.end();
        return;
      }
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "access-control-allow-origin": "*",
      });
      // event/data shape matches src/lib/api/sse.ts's `sseSender.send` exactly
      // — this is the contract src/lib/api/sse-client.ts parses, not a fixture
      // format invented for the test.
      res.write(
        `event: phase\ndata: ${JSON.stringify({ phase: "generating", attempt: 1 })}\n\n`,
      );
      res.write(
        `event: token\ndata: ${JSON.stringify({ kind: "reasoning", text: "" })}\n\n`,
      );
      // No res.end(): see the function doc comment above.
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        throw new Error("mock /ask SSE server did not bind a port");
      }
      resolve({ port: address.port, server });
    });
  });
}

/**
 * THE SURFACE THE REST OF THIS FILE CANNOT REACH. Every other /ask test above
 * scans either the resting page (OWNER_AXE_ROUTES) or the gated-control shape
 * (GATED_SURFACES) — neither ever puts a `phase`/`token` event through
 * AskActivityView (AskTemplate.tsx), the one genuinely live-updating region
 * `/ask` has. This test drives that region for real.
 *
 * ONE NETWORK STUB, stated plainly. Only `/api/v1/ask` is redirected to the
 * real local server above, so the client genuinely streams. No stub is needed
 * to unlock the Ask control itself — the block above already established that
 * this seeded stack (seed/data/models.json ships Anthropic `status: "connected"`)
 * never gates it, for any role.
 *
 * Driving a real Ollama call was ruled out: this seeded "connected" provider
 * is a display fixture, not a live credential, so a real generation call
 * would still degrade rather than stream, and would be slow even if it
 * didn't. Storybook was ruled out too — this repo has no `addon-a11y` and no
 * axe pass over `storybook-static` (`.storybook/main.ts` lists only
 * `@chromatic-com/storybook` and `@storybook/addon-vitest`), so scanning
 * `AskTemplate.stories.tsx`'s existing `AskingWithActivity` story would mean
 * standing up a second axe pipeline rather than reusing this one.
 */
test.describe("Accessibility — Ask streaming activity view", () => {
  test("the mid-stream activity indicator has no serious/critical/moderate axe violations", async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await restoreSession(context, ACCOUNTS.architect.email);

    const { port, server } = await startMockAskStream();
    try {
      await page.route("**/api/v1/ask", async (route) => {
        await route.continue({ url: `http://127.0.0.1:${String(port)}/api/v1/ask` });
      });

      await page.goto("/ask");
      await expect(page.getByRole("main")).toBeVisible();
      await page
        .getByLabel("Ask a question in plain language")
        .fill("which components have no owner?");
      await page
        .getByRole("main")
        .getByRole("button", { name: "Ask", exact: true })
        .click();

      // Real state, not a fixed wait: `askActivityLabel` renders "Thinking…"
      // only once the mocked `phase`/`token` events above were actually
      // received and processed by the running app. Scoped to the
      // `role="status"` region (AskActivityView) — the Ask button also reads
      // "Thinking…" while asking, so an unscoped lookup is ambiguous.
      await expect(page.getByRole("status").getByText("Thinking…")).toBeVisible();

      const violations = await gatedViolations(page);
      expect(violations.map(describe_), "axe violations on /ask mid-stream").toEqual([]);
    } finally {
      server.close();
    }
  });
});
