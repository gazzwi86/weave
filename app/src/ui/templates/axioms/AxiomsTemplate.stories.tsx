import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import governanceJson from "@seed/data/governance.json";
import graphJson from "@seed/data/graph.json";
import type {
  DecisionQueueItem,
  GovernanceResponse,
  RuleDraftResponse,
  SinglePointOfFailure,
} from "@/lib/schemas/governance";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";

import { AxiomsTemplate } from "./AxiomsTemplate";
import { GATE_REASONS } from "../permissions";
import { entityLookup, kindColors, kindOptionGroups } from "./axiomsDerive";

/* Bellbird fixtures — the same JSON the BFF serves; all counts derived. */
const SLICE = governanceJson as unknown as Omit<
  GovernanceResponse,
  "stats" | "decisionQueue" | "singlePointsOfFailure"
>;
const GRAPH = graphJson as unknown as ExploreGraphResponse;
// No live `serving` edges in this fixture (governance.json carries shapes,
// not graph edges), and `store/governance.ts`'s `rankViolations` is a
// server module (pulls in db/pool) this browser-run story cannot import —
// same flattening it does, at blast radius 0 for every row. Real ranking is
// proven live via governanceSlice's own tests (governance.test.ts), not here.
const DECISION_QUEUE: DecisionQueueItem[] = SLICE.rules.flatMap((r) =>
  r.fails.map((f) => ({
    ruleId: r.id,
    severity: r.severity,
    node: f.node,
    message: f.message,
    blastRadius: 0,
  })),
);
const SPOFS: SinglePointOfFailure[] = [];

/* Storybook has no BFF, so the drafting call is stubbed with one fixed answer:
 * the shape POST /api/v1/governance/rule-draft returns once its SHACL check
 * passes. What the model writes is graded in prompts/evals, not here. */
const DRAFT: RuleDraftResponse = {
  draft: {
    name: "FieldClassificationShape",
    targetKindId: "field",
    path: "bellbird:classification",
    constraintType: "required",
    severity: "Violation",
    message: "Every field must carry a data classification. Pick one before saving.",
  },
  agent: {
    name: "Weave agent",
    type: "SoftwareAgent",
    model: "claude-sonnet-5",
    prompt: "governance.shape v1",
  },
};

/** Entrance keyframes (drawers, modals, toasts) start at opacity 0 —
 * visibility assertions must waitFor or they race the animation. */
const untilVisible = async (get: () => HTMLElement) => {
  await waitFor(async () => {
    await expect(get()).toBeVisible();
  });
};

const meta = {
  title: "Templates/AxiomsTemplate",
  component: AxiomsTemplate,
  // The template calls useRouter() directly ("Open instance" pushes to
  // /entities?selected=<node>) — opt into the addon's App Router mock so it
  // doesn't fall through to the real Next.js hook, which throws with no provider.
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true } },
  decorators: [
    (Story) => (
      <ToastProvider>
        <div style={{ height: "100dvh" }}>
          <Story />
        </div>
      </ToastProvider>
    ),
  ],
  args: {
    documents: SLICE.documents,
    statements: SLICE.statements,
    rules: SLICE.rules,
    decisionQueue: DECISION_QUEUE,
    singlePointsOfFailure: SPOFS,
    kindGroups: kindOptionGroups(GRAPH),
    kindColors: kindColors(GRAPH),
    entities: entityLookup(GRAPH),
    onDraftRule: () => Promise.resolve(DRAFT),
    onCommitRule: () => Promise.resolve(),
    onRetireRule: () => Promise.resolve(),
    onCreateStatement: () => Promise.resolve(),
    onSaveStatement: () => Promise.resolve(),
    onDeleteStatement: () => Promise.resolve(),
  },
} satisfies Meta<typeof AxiomsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The five-tab shell renders, Statements is the default. */
export const Statements: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Rules")).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "Statements" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    for (const label of [
      "Statements",
      "Checks",
      "Derivations",
      "Vocabulary",
      "Questions",
    ])
      await expect(canvas.getByRole("tab", { name: label })).toBeVisible();
  },
};

/** Statements tab: doc + enforced/recorded filters over the StatementCards. */
export const StatementFilters: Story = {
  play: async ({ canvas, userEvent }) => {
    // 15 statements in the slice (each card's q-src line carries the source).
    // Council T6 (2026-08-06) added "Domain ownership" and "Goal ownership".
    expect(canvas.getAllByText(/· dcterms:source/)).toHaveLength(15);
    // Filter to the Payments doc: only PAN masking remains.
    await userEvent.click(canvas.getByRole("button", { name: "Payments" }));
    expect(canvas.getAllByText(/· dcterms:source/)).toHaveLength(1);
    await expect(canvas.getByText("PAN masking")).toBeVisible();
    // Enforced filter drops recorded-only statements entirely.
    await userEvent.click(canvas.getByRole("button", { name: "All documents" }));
    await userEvent.click(canvas.getByRole("button", { name: "Enforced" }));
    expect(canvas.getAllByText(/Enforced by/)).toHaveLength(5);
    // Recorded + Payments = nothing → empty state.
    await userEvent.click(canvas.getByRole("button", { name: "Recorded only" }));
    await userEvent.click(canvas.getByRole("button", { name: "Payments" }));
    await expect(canvas.getByText("No statements match this filter")).toBeVisible();
  },
};

/** Enforced-by chip jumps to the Checks tab with that shape expanded. */
export const JumpToShape: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: /Enforced by CardDataShape/ }),
    );
    await expect(canvas.getByRole("tab", { name: "Checks" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // The shape's detail is expanded — CardDataShape conforms.
    await expect(canvas.getByText(/✓ Conforms — all 1 targets pass/)).toBeVisible();
  },
};

/** Checks tab: decision queue, health strip, expandable ValidationReport rows. */
export const Checks: Story = {
  args: { initialTab: "checks" },
  play: async ({ canvas, userEvent }) => {
    // Decision queue ranks every fail; this fixture has no serving edges, so
    // every row shows blast radius 0 — the ranking is proven live elsewhere
    // (governance.test.ts's rankViolations/blastRadius suites).
    await expect(
      canvas.getByText("Decision queue — highest blast radius first"),
    ).toBeVisible();
    // Health strip: ComponentOwnerShape passes 3 of 9 → 33%.
    await expect(canvas.getByText("33%")).toBeVisible();
    // Expand a failing shape → sh:ValidationResult detail, one row per focus node.
    await userEvent.click(
      canvas.getByRole("button", {
        name: /Every component must have a domain or an actor/,
      }),
    );
    await expect(canvas.getByText("bellbird:component/marketman")).toBeVisible();
    // Fix with AI states the feature is unbuilt and offers no action — one button
    // per failing focus node, so take the first.
    await userEvent.click(canvas.getAllByRole("button", { name: "Fix with AI" })[0]);
    await untilVisible(() => canvas.getByText(/not built yet/));
  },
};

/** `?axiom=<shapeId>` (rules/page.tsx's `initialRule`) opens the check
 * drawer directly on the Checks tab, prefilled to edit that shape — the
 * deep link a Statement's "Enforced by" chip does NOT use (that's
 * JumpToShape, which only expands the row inline). */
export const OpenCheckFromDeepLink: Story = {
  args: { initialRule: "CardDataShape" },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole("tab", { name: "Checks" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const body = within(canvasElement.ownerDocument.body);
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await expect(drawer.getByLabelText("Shape name")).toHaveValue("CardDataShape");
  },
};

/** Retire routes through the shared confirm modal (destructive pattern). */
export const RetireRule: Story = {
  args: { initialTab: "checks" },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole("button", { name: "Retire ServiceOwnerShape" }),
    );
    await untilVisible(() => body.getByText("Retire ServiceOwnerShape?"));
    await userEvent.click(body.getByRole("button", { name: "Retire" }));
    await untilVisible(() =>
      canvas.getByText(/ServiceOwnerShape retired — its results were cleared/),
    );
  },
};

/** Rule authoring: NL draft → humanised pickers → SHACL preview → validation. */
export const AuthorRule: Story = {
  args: { initialTab: "checks" },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "New rule" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    // Draft from the default prose — the model fills the structured form.
    await userEvent.click(drawer.getByRole("button", { name: "Draft with AI" }));
    await waitFor(async () => {
      await expect(drawer.getByLabelText("Shape name")).toHaveValue(
        "FieldClassificationShape",
      );
    });
    // The draft says who wrote it, and that it is not a rule until committed.
    await expect(drawer.getByText(/prov:SoftwareAgent/)).toBeVisible();
    // Humanised grouped picker: plain label first, mono IRI in the hint.
    const target = drawer.getByLabelText("Applies to");
    await expect(target).toHaveValue("field");
    await expect(drawer.getByText(/· bellbird:Field$/)).toBeVisible();
    // The live SHACL preview reflects the form.
    await expect(drawer.getByText(/sh:targetClass bellbird:Field/)).toBeVisible();
    await expect(drawer.getByText(/sh:path bellbird:classification/)).toBeVisible();
    // Retarget to a Task — humanised option text, preview follows.
    await userEvent.selectOptions(target, "task");
    await expect(drawer.getByText(/sh:targetClass bellbird:Task/)).toBeVisible();
    // Message is required: clear it and committing shows the error state.
    await userEvent.clear(drawer.getByLabelText("Message *"));
    await userEvent.click(drawer.getByRole("button", { name: "Commit rule" }));
    await expect(drawer.getByText(/A plain-English message is required/)).toBeVisible();
    await userEvent.type(
      drawer.getByLabelText("Message *"),
      "Every task needs an owner.",
    );
    await userEvent.click(drawer.getByRole("button", { name: "Commit rule" }));
    await untilVisible(() =>
      canvas.getByText(/committed — it now checks every merge at Violation severity/),
    );
  },
};

/**
 * No model key: drafting pauses and says so, and the form still authors a rule
 * by hand (.SPEC.md §7 degraded state, manual scenario 3).
 */
export const CheckDrawerNoModelKey: Story = {
  args: { initialTab: "checks", aiDisabled: true },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "New rule" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await expect(drawer.getByText(/Connect a model key to draft a shape/)).toBeVisible();
    // aria-disabled, not `disabled`: the button stays in the tab order so a
    // keyboard user reaches the explanation (CheckDrawer.tsx).
    await expect(drawer.getByRole("button", { name: "Draft with AI" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    // The form itself stays usable with no model key — form-first authoring.
    await expect(drawer.getByLabelText("Shape name")).toBeEnabled();
  },
};

/**
 * A draft the SHACL compiler refused never fills the form: the drawer shows
 * the reason and the form stays exactly as the steward left it (form-first —
 * it was already open and hand-editable before the draft was attempted).
 */
export const CheckDrawerDraftRefused: Story = {
  args: {
    initialTab: "checks",
    onDraftRule: () =>
      Promise.reject(
        new Error(
          'The drafted shape does not parse as SHACL: FieldShape: unknown prefix in "acme:classification".',
        ),
      ),
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "New rule" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await userEvent.click(drawer.getByRole("button", { name: "Draft with AI" }));
    await untilVisible(() => drawer.getByRole("alert"));
    await expect(drawer.getByText(/unknown prefix/)).toBeVisible();
    // Form-first: the field stays put, untouched by the refused draft.
    await expect(drawer.getByLabelText("Shape name")).toHaveValue("");
  },
};

/** Compile-to-rule prefills the drawer from the statement (Q9→Q5 bridge). */
export const CompileStatement: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getAllByRole("button", { name: /Compile to rule with AI/ })[0],
    );
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    // Seeded from "Allergen availability": SHOULD → Warning, quote → message.
    await expect(drawer.getByLabelText("Shape name")).toHaveValue(
      "AllergenavailabilityShape",
    );
    await expect(drawer.getByLabelText("Severity")).toHaveValue("Warning");
    await expect(drawer.getByLabelText("Message *")).toHaveValue(
      "Allergen information SHOULD be linked and reviewed for every menu item at each menu change.",
    );
  },
};

/**
 * Hand-authoring a statement (form-first, same convention as CheckDrawer):
 * name then quote are required in that order, and a successful submit closes
 * the drawer and toasts.
 */
export const AuthorStatement: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "New statement" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    // Name is required first.
    await userEvent.click(drawer.getByRole("button", { name: "Add statement" }));
    await expect(drawer.getByText(/Name the statement/)).toBeVisible();
    await userEvent.type(
      drawer.getByLabelText("Statement name *"),
      "Table booking window",
    );
    // Then the quote.
    await userEvent.click(drawer.getByRole("button", { name: "Add statement" }));
    await expect(drawer.getByText(/Quote the governing sentence/)).toBeVisible();
    await userEvent.selectOptions(drawer.getByLabelText("RFC level"), "SHOULD");
    await userEvent.type(
      drawer.getByLabelText("Quote *"),
      "Tables SHOULD be released for booking no more than 60 days ahead.",
    );
    await userEvent.click(drawer.getByRole("button", { name: "Add statement" }));
    await untilVisible(() => canvas.getByText(/“Table booking window” added/));
  },
};

/** Edit prefills the drawer (name read-only, the store key) and Save closes it;
 * Delete routes through the shared confirm modal, same as Retire. */
export const EditAndDeleteStatement: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Edit PAN masking" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await expect(drawer.getByLabelText("Statement name *")).toBeDisabled();
    await expect(drawer.getByLabelText("Statement name *")).toHaveValue("PAN masking");
    await userEvent.click(drawer.getByRole("button", { name: "Save statement" }));
    await untilVisible(() => canvas.getByText(/“PAN masking” saved/));
    // Delete: confirm modal, same pattern as RetireRule.
    await userEvent.click(canvas.getByRole("button", { name: "Delete PAN masking" }));
    await untilVisible(() => body.getByText(/Delete .PAN masking.\?/));
    await userEvent.click(body.getByRole("button", { name: "Delete" }));
    await untilVisible(() => canvas.getByText(/“PAN masking” deleted/));
  },
};

/** A CONTRIBUTOR on the Checks tab: shapes are Steward work, and say so. */
export const GatedForContributor: Story = {
  args: { initialTab: "checks", gates: { shape: GATE_REASONS.shape } },
};

/* Derivations is a real, self-fetching panel now (Phase 3b task 2) — no
 * QueryClientProvider lives in this file's decorator, and none should be
 * added here just for one tab. Its story lives standalone next to it:
 * DerivationsPanel.stories.tsx. The other two tabs are still placeholders. */
