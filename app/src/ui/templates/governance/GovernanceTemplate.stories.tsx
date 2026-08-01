import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import governanceJson from "@seed/data/governance.json";
import graphJson from "@seed/data/graph.json";
import wikiJson from "@seed/data/wiki.json";
import type { GovernanceResponse, RuleDraftResponse } from "@/lib/schemas/governance";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { WikiPage } from "@/lib/schemas/wiki";

import { GovernanceTemplate } from "./GovernanceTemplate";
import { GATE_REASONS } from "../permissions";
import {
  entityLookup,
  kindColors,
  kindOptionGroups,
  wikiPathForDoc,
} from "./governanceDerive";

/* Bellbird fixtures — the same JSON the BFF serves; all counts derived. */
const SLICE = governanceJson as unknown as Omit<GovernanceResponse, "stats">;
const GRAPH = graphJson as unknown as ExploreGraphResponse;
const STATS: GovernanceResponse["stats"] = {
  shapes: SLICE.rules.length,
  violations: SLICE.rules
    .filter((r) => r.severity === "violation")
    .reduce((n, r) => n + r.fails.length, 0),
  warnings: SLICE.rules
    .filter((r) => r.severity === "warning")
    .reduce((n, r) => n + r.fails.length, 0),
};
/* Governance documents ARE wiki pages (W2) — matched by derived path. */
const DOC_PAGES = Object.fromEntries(
  SLICE.documents.flatMap((doc) => {
    const page = (wikiJson.pages as unknown as WikiPage[]).find(
      (p) => p.id === wikiPathForDoc(doc.name),
    );
    return page === undefined ? [] : [[doc.name, page] as const];
  }),
);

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
  title: "Templates/GovernanceTemplate",
  component: GovernanceTemplate,
  // The template now calls useRouter() directly (FIX 4: "Open instance" pushes
  // to /entities?selected=<node>) — opt into the addon's App Router mock so it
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
    stats: STATS,
    kindGroups: kindOptionGroups(GRAPH),
    kindColors: kindColors(GRAPH),
    entities: entityLookup(GRAPH),
    docPages: DOC_PAGES,
    onDraftRule: () => Promise.resolve(DRAFT),
    onCommitRule: () => Promise.resolve(),
    onRetireRule: () => Promise.resolve(),
    onCreateStatement: () => Promise.resolve(),
    onSaveStatement: () => Promise.resolve(),
    onDeleteStatement: () => Promise.resolve(),
  },
} satisfies Meta<typeof GovernanceTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Documents tab: pipeline strip and per-doc counts derived from statements. */
export const Documents: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Constitution rules")).toBeVisible();
    await expect(canvas.getByText(/sources are extracted into statements/)).toBeVisible();
    // Brand Guidelines v3: 5 statements, 0 compiled, 5 annotation only —
    // derived from the statements list, never stored.
    const brand = within(
      canvas
        .getByText("Brand Guidelines v3")
        .closest("div[class*=rounded-lg]") as HTMLElement,
    );
    expect(brand.getAllByText("5")).toHaveLength(2);
    await expect(brand.getByText("0")).toBeVisible();
    // Food Safety Manual v2: 2 statements, 0 compiled, 2 annotation only — the
    // allergen shape was retired because no allergen predicate exists to check.
    const food = within(
      canvas
        .getByText("Food Safety Manual v2")
        .closest("div[class*=rounded-lg]") as HTMLElement,
    );
    expect(food.getAllByText("2")).toHaveLength(2);
    await expect(food.getByText("0")).toBeVisible();
  },
};

/** Named-graph toggle: deactivating a document dims it and its statements. */
export const NamedGraphToggle: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("switch", { name: "Enterprise Cloud Standard policy graph" }),
    );
    await untilVisible(() =>
      canvas.getByText(/policy graph deactivated — its shapes stop running/),
    );
    await expect(canvas.getByText("named graph · off")).toBeVisible();
    // Its statements now carry the sh:deactivated pill.
    await userEvent.click(canvas.getByRole("tab", { name: "Statements" }));
    await expect(canvas.getAllByText("sh:deactivated")).toHaveLength(3);
  },
};

/** View document: the doc IS its wiki page — rendered with annotations. */
export const ViewDocument: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    const foodCard = canvas
      .getByText("Food Safety Manual v2")
      .closest("div[class*=rounded-lg]") as HTMLElement;
    await userEvent.click(
      within(foodCard).getByRole("button", { name: /View document/ }),
    );
    // Wiki-page render: headings, the annotation highlight (= the extracted
    // statement's quote, verbatim) and the entity/wikilink chips.
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await untilVisible(() => drawer.getByText("§2 Temperature control"));
    await expect(
      drawer.getByText(/Temperature logs MUST be retained for a minimum of three months/),
    ).toBeVisible();
    await expect(
      drawer.getByRole("button", { name: "Food safety, day to day" }),
    ).toBeVisible();
    await expect(drawer.getByText("policy-doc")).toBeVisible();
    // T1c: a doc with a wiki page offers Edit → deep-links to /wiki?page=…
    // (default handler here just toasts the hand-off).
    await userEvent.click(drawer.getByRole("button", { name: /Edit/ }));
    await untilVisible(() =>
      canvas.getByText(/Opening “Food Safety Manual v2” in the Wiki editor/),
    );
  },
};

/** Add document (wave-7 item 5): wiki-page creation stub, one substrate. */
export const AddDocument: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Add document" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await untilVisible(() => drawer.getByText(/one substrate, two/));
    await expect(drawer.getByText(/drop a file on/)).toBeVisible();
    // Title is required.
    await userEvent.click(drawer.getByRole("button", { name: "Create page" }));
    await expect(drawer.getByText(/Name the document/)).toBeVisible();
    await userEvent.type(
      drawer.getByLabelText("Document title *"),
      "Workplace Safety Policy v1",
    );
    await userEvent.click(drawer.getByRole("button", { name: "Create page" }));
    await untilVisible(() =>
      canvas.getByText(/Draft policy page “Workplace Safety Policy v1” created/),
    );
  },
};

/** Statements tab: doc + enforced/recorded filters over the StatementCards. */
export const StatementFilters: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Statements" }));
    // 13 statements in the slice (each card's q-src line carries the source).
    expect(canvas.getAllByText(/· dcterms:source/)).toHaveLength(13);
    // Filter to the Payments doc: only PAN masking remains.
    await userEvent.click(canvas.getByRole("button", { name: "Payments" }));
    expect(canvas.getAllByText(/· dcterms:source/)).toHaveLength(1);
    await expect(canvas.getByText("PAN masking")).toBeVisible();
    // Enforced filter drops recorded-only statements entirely.
    await userEvent.click(canvas.getByRole("button", { name: "All documents" }));
    await userEvent.click(canvas.getByRole("button", { name: "Enforced" }));
    expect(canvas.getAllByText(/Enforced by/)).toHaveLength(3);
    // Recorded + Payments = nothing → empty state.
    await userEvent.click(canvas.getByRole("button", { name: "Recorded only" }));
    await userEvent.click(canvas.getByRole("button", { name: "Payments" }));
    await expect(canvas.getByText("No statements match this filter")).toBeVisible();
  },
};

/** Enforced-by chip jumps to the Rules tab with that shape expanded. */
export const JumpToShape: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Statements" }));
    await userEvent.click(
      canvas.getByRole("button", { name: /Enforced by CardDataShape/ }),
    );
    await expect(canvas.getByRole("tab", { name: "Rules" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // The shape's detail is expanded — CardDataShape conforms.
    await expect(canvas.getByText(/✓ Conforms — all 1 targets pass/)).toBeVisible();
  },
};

/** Rules tab: derived KPIs, health strip, expandable ValidationReport rows. */
export const Rules: Story = {
  args: { initialTab: "rules" },
  play: async ({ canvas, userEvent }) => {
    // KPI values derive from the rules: 5 shapes, 6 violations, 1 warning.
    await expect(canvas.getByText("active rules (shapes)")).toBeVisible();
    await expect(canvas.getByText("violations — block merges")).toBeVisible();
    await expect(canvas.getByText("warnings — reported only")).toBeVisible();
    // Health strip: ComponentOwnerShape passes 3 of 9 → 33%.
    await expect(canvas.getByText("33%")).toBeVisible();
    // Expand a failing shape → sh:ValidationResult detail, one row per focus node.
    await userEvent.click(
      canvas.getByRole("button", {
        name: /Every component must have a domain or an actor/,
      }),
    );
    await expect(canvas.getByText("bellbird:component/marketman")).toBeVisible();
    // Fix with AI is the canned unavailable state with a retry action — one
    // button per failing focus node, so take the first.
    await userEvent.click(canvas.getAllByRole("button", { name: "Fix with AI" })[0]);
    await untilVisible(() => canvas.getByText(/AI assist is unavailable right now/));
  },
};

/** Retire routes through the shared confirm modal (destructive pattern). */
export const RetireRule: Story = {
  args: { initialTab: "rules" },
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
  args: { initialTab: "rules" },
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
export const RuleDrawerNoModelKey: Story = {
  args: { initialTab: "rules", aiDisabled: true },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "New rule" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await expect(drawer.getByText(/Connect a model key to draft a shape/)).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Draft with AI" })).toBeDisabled();
    // The form itself stays usable with no model key — form-first authoring.
    await expect(drawer.getByLabelText("Shape name")).toBeEnabled();
  },
};

/**
 * A draft the SHACL compiler refused never fills the form: the drawer shows
 * the reason and the form stays exactly as the steward left it (form-first —
 * it was already open and hand-editable before the draft was attempted).
 */
export const RuleDrawerDraftRefused: Story = {
  args: {
    initialTab: "rules",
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
    await userEvent.click(canvas.getByRole("tab", { name: "Statements" }));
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
 * Hand-authoring a statement (form-first, same convention as RuleDrawer):
 * name then quote are required in that order, and a successful submit closes
 * the drawer and toasts.
 */
export const AuthorStatement: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("tab", { name: "Statements" }));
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
    await userEvent.click(canvas.getByRole("tab", { name: "Statements" }));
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

/** A CONTRIBUTOR on the Rules tab: shapes are Steward work, and say so. */
export const GatedForContributor: Story = {
  args: { initialTab: "rules", gates: { shape: GATE_REASONS.shape } },
};
