import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import governanceJson from "@seed/data/governance.json";
import graphJson from "@seed/data/graph.json";
import proposalsJson from "@seed/data/proposals.json";
import tripleDiffsJson from "../../../../test/data/triple-diffs.json";
import type { MergeResponse, Proposal, ProposalsResponse } from "@/lib/schemas/proposals";

import { VersionsTemplate } from "./VersionsTemplate";
import { GATE_REASONS } from "../permissions";

/* Bellbird fixtures — the same JSON the BFF serves; numbers below are derived.
   The diffs are the exception and come from `test/data`: the real slice derives them
   from `change_log` (lib/store/history.ts), so there is nothing in the seed to read. */
const SLICE = {
  ...(proposalsJson as unknown as Omit<
    ProposalsResponse,
    "currentVersion" | "versions" | "tripleDiffs"
  >),
  tripleDiffs: tripleDiffsJson as unknown as ProposalsResponse["tripleDiffs"],
};
const VERSIONS = graphJson.versions as ProposalsResponse["versions"];
const WARNINGS = governanceJson.rules
  .filter((r) => r.severity === "warning")
  .reduce((n, r) => n + r.fails.length, 0);
const VIOLATIONS = governanceJson.rules
  .filter((r) => r.severity === "violation")
  .reduce((n, r) => n + r.fails.length, 0);
/** The real graph entities — same 43 nodes the BFF's explore-graph slice serves. */
const ENTITIES = graphJson.nodes.map((node) => ({
  id: node.id,
  name: node.name,
  kindLabel: graphJson.kinds[node.kind as keyof typeof graphJson.kinds].label,
}));

/** Entrance keyframes (drawers, toasts) start at opacity 0 — visibility
 * assertions must waitFor or they race the animation (reports/react-shell.md). */
const untilVisible = async (get: () => HTMLElement) => {
  await waitFor(async () => {
    await expect(get()).toBeVisible();
  });
};

const meta = {
  title: "Templates/VersionsTemplate",
  component: VersionsTemplate,
  parameters: { layout: "fullscreen" },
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
    currentVersion: graphJson.currentVersion,
    versions: VERSIONS,
    proposals: SLICE.proposals,
    tripleDiffs: SLICE.tripleDiffs,
    warningCount: WARNINGS,
    violationCount: VIOLATIONS,
    entities: ENTITIES,
    onStageChange: fn(() => Promise.resolve()),
    onRequestChanges: fn(),
    // Real BFF mutations (POST /api/v1/proposals, /proposals/{id}/merge, /versions) —
    // stories mock the resolved value the way `onStageChange` above already did;
    // the `proposals`/`versions` args stay static, so a story that needs the page
    // to look post-mutation overrides `args.proposals` rather than expecting the
    // mock's return value to flow back into props (that round trip is the real
    // container's job — src/app/(workspace)/versions/page.tsx — not this template's).
    onCreateProposal: fn(() =>
      Promise.resolve({
        id: "p-new",
        name: "New proposal",
        status: "open",
        owner: "Gareth Williams",
        opened: "Just now",
        intent: "No intent recorded yet.",
        approvals: 0,
        changes: [],
        conflicts: [],
      } satisfies Proposal),
    ),
    onMerge: fn((): Promise<MergeResponse> =>
      Promise.resolve({
        merged: true,
        blocking: [],
        added: 0,
        removed: 0,
        movedToFollowUp: 0,
        rejected: 0,
      }),
    ),
    onPublish: fn(() => Promise.resolve()),
    onViewOnCanvas: fn(),
    onViewRules: fn(),
    onOpenRule: fn(),
  },
} satisfies Meta<typeof VersionsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Current-version card, proposal list and the derived timeline. */
export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("Versions & changes")).toBeVisible();
    // The seed has live Violation-severity fails (governance.json), so the
    // compliance line must say "failing", never "pass" — on the current-version
    // card chip and frozen onto the latest timeline entry.
    expect(
      canvas.getAllByText(`Rules failing (SHACL) · ${String(VIOLATIONS)} violations`),
    ).toHaveLength(2);
    // The card chip is a link to Governance › Rules (the timeline copy is not —
    // it's a past-version snapshot, not this component).
    const chip = canvas.getByRole("button", {
      name: `Rules failing (SHACL) · ${String(VIOLATIONS)} violations`,
    });
    await userEvent.click(chip);
    expect(args.onOpenRule).toHaveBeenCalled();
    // The seed's already-merged "Supplier onboarding" proposal IS the changeset:
    // merged, and with no `publishedInVersionId` (migrations/0020) it has not been
    // frozen into a version yet. Publishing v15 is what would take it off this line.
    await expect(
      canvas.getByText(
        /Changeset: 5 changes since v14 — merged from “Supplier onboarding”/,
      ),
    ).toBeVisible();
    // All three proposals render with their status pills ("draft" also labels
    // the DAG's draft stop inside the closed advanced drawer — hence getAll).
    await expect(canvas.getByText("Menu refresh Q3")).toBeVisible();
    await expect(canvas.getByText("open")).toBeVisible();
    expect(canvas.getAllByText("draft").length).toBeGreaterThan(0);
    await expect(canvas.getByText("merged")).toBeVisible();
    // Timeline: latest version glows with a release note derived from the
    // triple diff (8 adds + 2 dels across 4 subjects on v14).
    await expect(canvas.getByText("latest")).toBeVisible();
    await expect(
      canvas.getByText(/10 triple changes \(\+8 −2\) across 4 entities/),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Diff vs v13" })).toBeVisible();
  },
};

/** Expanding an open proposal shows the branch banner, changelog and review meter. */
export const ReviewChanges: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await expect(canvas.getByRole("status")).toHaveTextContent(
      /Viewing proposal: Menu refresh Q3/,
    );
    await expect(
      canvas.getByText(/Winter menu changes, allergen matrix v3/),
    ).toBeVisible();
    // 4 of 12 ACCEPTED in the data — the meter counts decisions, not tick boxes,
    // and there is no checkbox left to tick.
    expect(canvas.getAllByText("4/12 reviewed").length).toBeGreaterThan(0);
    expect(canvas.queryByRole("checkbox")).toBeNull();
    // Exit returns to main — banner gone.
    await userEvent.click(canvas.getByRole("button", { name: "Exit" }));
    expect(canvas.queryByRole("status")).toBeNull();
  },
};

/**
 * Merge flow (Q2=C): conflict picker cards gate the merge, then the real
 * POST .../merge mutation fires. What changes on screen after a successful
 * merge (status pill, draft note) is the container's refetch, not this
 * template's job — src/app/(workspace)/versions/page.tsx invalidates
 * ["proposals"] on `onMerge` success — so this story asserts the call and
 * the immediate toast, the same boundary `StageChange` below asserts at.
 */
export const MergeWithConflicts: Story = {
  args: {
    onMerge: fn((): Promise<MergeResponse> =>
      Promise.resolve({
        merged: true,
        blocking: [],
        added: 12,
        removed: 0,
        followUpId: "p-followup",
        movedToFollowUp: 8,
        rejected: 0,
      }),
    ),
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Merge into main" }));
    await expect(canvas.getByText("2 competing facts")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Complete merge" })).toBeDisabled();
    // Pick a winner per competing fact.
    await userEvent.click(canvas.getByRole("button", { name: /Front of House/ }));
    await userEvent.click(canvas.getByRole("button", { name: /Allergen matrix v3/ }));
    await expect(canvas.getByText("2/2 resolved")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Complete merge" }));
    // 8 of the 12 changes were never accepted, so the merge stops to ask where they
    // go. Confirming with nothing ticked carries all 8 to the follow-up proposal.
    await untilVisible(() => canvas.getByText("8 changes will not be merged"));
    await userEvent.click(canvas.getByRole("button", { name: "Merge accepted changes" }));
    await waitFor(() => {
      expect(args.onMerge).toHaveBeenCalledWith("menu", []);
    });
    await untilVisible(() =>
      canvas.getByText(/Merged “Menu refresh Q3” into main — 12 triples added/),
    );
  },
};

/** A blocked merge (`merged: false`) is a normal outcome — named inline, not a
 * toast error, with every refusing SHACL violation's own `resultMessage`. */
export const MergeBlocked: Story = {
  args: {
    onMerge: fn((): Promise<MergeResponse> =>
      Promise.resolve({
        merged: false,
        added: 0,
        removed: 0,
        movedToFollowUp: 0,
        rejected: 0,
        blocking: [
          {
            focusNode: "bellbird:menu-item/winter-mushroom-toastie",
            resultPath: "bellbird:allergenMatrix",
            inversePath: false,
            value: null,
            resultSeverity: "Violation",
            sourceShape: "MenuItemShape",
            sourceConstraintComponent: "sh:MinCountConstraintComponent",
            resultMessage: "Every menu item needs an allergen matrix link.",
          },
        ],
      }),
    ),
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Merge into main" }));
    await userEvent.click(canvas.getByRole("button", { name: /Front of House/ }));
    await userEvent.click(canvas.getByRole("button", { name: /Allergen matrix v3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Complete merge" }));
    await untilVisible(() => canvas.getByText("8 changes will not be merged"));
    await userEvent.click(canvas.getByRole("button", { name: "Merge accepted changes" }));
    await waitFor(() => {
      expect(args.onMerge).toHaveBeenCalledWith("menu", []);
    });
    await untilVisible(() => canvas.getByText("Merge refused — 1 rule would break"));
    await expect(
      canvas.getByText(/Every menu item needs an allergen matrix link/),
    ).toBeVisible();
  },
};

/** A real merge failure (already merged, forbidden, network) — unlike `MergeBlocked`
 * above, this one IS thrown, so it gets the same error toast the other mutations do. */
export const MergeError: Story = {
  args: {
    onMerge: fn((): Promise<MergeResponse> =>
      Promise.reject(new Error("Proposal 'menu' is already merged.")),
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Merge into main" }));
    await userEvent.click(canvas.getByRole("button", { name: /Front of House/ }));
    await userEvent.click(canvas.getByRole("button", { name: /Allergen matrix v3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Complete merge" }));
    await untilVisible(() => canvas.getByText("8 changes will not be merged"));
    await userEvent.click(canvas.getByRole("button", { name: "Merge accepted changes" }));
    await untilVisible(() => canvas.getByText(/Proposal 'menu' is already merged/));
  },
};

/** Publish drawer: an empty changeset blocks publishing with an empty state. */
export const PublishEmptyChangeset: Story = {
  args: {
    // Exclude the seed's already-merged proposal so the changeset is genuinely empty.
    proposals: SLICE.proposals.filter((p) => p.status !== "merged"),
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole("button", { name: "Review & publish changeset" }),
    );
    await untilVisible(() => body.getByText("No unpublished changes"));
    await expect(body.getByRole("button", { name: "Publish v15" })).toBeDisabled();
    await userEvent.click(body.getByRole("button", { name: "Keep reviewing" }));
    // Draft proposals submit for review from their detail panel.
    await userEvent.click(canvas.getByRole("button", { name: /Loyalty tier rework/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Submit for review" }));
    await untilVisible(() =>
      canvas.getByText(/Loyalty tier rework submitted for review/),
    );
  },
};

/**
 * Publish with the required release note. The changeset groups come from the seed's
 * already-merged "Supplier onboarding" proposal — a fresh in-session merge is
 * MergeWithConflicts' own scenario above, and (per that story's header) does not
 * flow back into these static props, so this story starts from a proposal set
 * that is already merged rather than performing one.
 */
export const MergeAndPublish: Story = {
  args: {
    onPublish: fn(() => Promise.resolve()),
  },
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole("button", { name: "Review & publish changeset" }),
    );
    // Changeset groups + pre-publish checks inside the drawer.
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await untilVisible(() => drawer.getByText(/SHACL/));
    // One group per source proposal, headed by its name and owner exactly once —
    // the group used to repeat the proposal name a second time as a "via …"
    // attribution; that carried no information the header didn't already have.
    await expect(drawer.getByText("“Supplier onboarding” — Ben Melbourne")).toBeVisible();
    expect(drawer.queryByText(/via “Supplier onboarding”/)).not.toBeInTheDocument();
    // The seed has live violations, so the preflight row must say "failing", not
    // "pass" — the row itself is a link to Governance › Rules.
    await expect(
      drawer.getByRole("button", {
        name: new RegExp(`failing · ${String(VIOLATIONS)} violations`),
      }),
    ).toBeVisible();
    // Release note is required — publishing without one shows the error state.
    await userEvent.click(drawer.getByRole("button", { name: "Publish v15" }));
    await expect(drawer.getByText(/A release note is required/)).toBeVisible();
    await userEvent.type(
      drawer.getByLabelText("Release note *"),
      "Bidfood onboarded as a modelled supplier.",
    );
    await userEvent.click(drawer.getByRole("button", { name: "Publish v15" }));
    await waitFor(() => {
      expect(args.onPublish).toHaveBeenCalledWith(
        "Bidfood onboarded as a modelled supplier.",
      );
    });
    await untilVisible(() =>
      canvas.getByText(/v15 published — prov:wasRevisionOf v14 recorded/),
    );
  },
};

/** Advanced drawer: branch DAG, triple diff and the AI explain layers (wave-7). */
export const AdvancedDiff: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Advanced" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await untilVisible(() => drawer.getByRole("img", { name: /Branch graph/ }));
    await expect(drawer.getByText("bellbird:process/order-handling")).toBeVisible();
    // Derived add/remove chips for the draft diff (8 adds, 4 removals).
    await expect(drawer.getByText("+8")).toBeVisible();
    await expect(drawer.getByText("−4")).toBeVisible();
    // Whole-diff explain, derived from the diff's own counts (the canned per-version
    // narratives in diffExplain.ts were deleted with the release note that replaced them).
    await userEvent.click(drawer.getByRole("button", { name: "Explain this change" }));
    await expect(
      drawer.getByText(/8 facts added and 4 removed across 4 entities/),
    ).toBeVisible();
    // Per-entity explain derives its sentence from the group's own counts.
    await userEvent.click(
      drawer.getByRole("button", {
        name: "Explain the change to bellbird:artefact/menu-photos-v2",
      }),
    );
    await expect(
      drawer.getByText(
        /0 facts added and 2 removed on bellbird:artefact\/menu-photos-v2/,
      ),
    ).toBeVisible();
  },
};

/** Version-card diff buttons retarget the drawer at that version's diff. */
export const VersionDiff: Story = {
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Diff vs v13" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await untilVisible(() => drawer.getByText("Advanced — Diff v13 → v14"));
    await expect(drawer.getByText("bellbird:field/card_pan")).toBeVisible();
    // Two close affordances: the drawer-head X (aria-label) and the footer button.
    await userEvent.click(drawer.getAllByRole("button", { name: "Close" })[1]);
    await userEvent.click(canvas.getAllByRole("button", { name: "View on canvas" })[0]);
    await expect(args.onViewOnCanvas).toHaveBeenCalledWith("v14");
  },
};

/**
 * Start-proposal drawer: name validation, POST /api/v1/proposals, then the
 * server's own returned branch is what gets viewed — not what was typed, since
 * the id and everything else about the new row is server-assigned.
 */
export const StartProposal: Story = {
  args: {
    onCreateProposal: fn(() =>
      Promise.resolve({
        id: "p-summer-2027",
        name: "Summer menu 2027",
        status: "open",
        owner: "Gareth Williams",
        opened: "Just now",
        intent: "No intent recorded yet.",
        approvals: 0,
        changes: [],
        conflicts: [],
      } satisfies Proposal),
    ),
    // Storybook's static args re-render this template with the SAME proposals
    // list the mock's return value is not part of, so the new branch is only
    // findable if `proposals` already includes it — a lighter version of the
    // same override MergeAndPublish above needed.
    proposals: [
      ...SLICE.proposals,
      {
        id: "p-summer-2027",
        name: "Summer menu 2027",
        status: "open",
        owner: "Gareth Williams",
        opened: "Just now",
        intent: "No intent recorded yet.",
        approvals: 0,
        changes: [],
        conflicts: [],
      } satisfies Proposal,
    ],
  },
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole("button", { name: "Start a change proposal" }),
    );
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await userEvent.click(drawer.getByRole("button", { name: "Create proposal" }));
    await expect(drawer.getByText(/Give the proposal a name/)).toBeVisible();
    await userEvent.type(drawer.getByLabelText("Proposal name *"), "Summer menu 2027");
    await userEvent.click(drawer.getByRole("button", { name: "Create proposal" }));
    await waitFor(() => {
      expect(args.onCreateProposal).toHaveBeenCalledWith({
        name: "Summer menu 2027",
        intent: undefined,
      });
    });
    // New branch: banner active, empty changelog explains how changes land.
    await untilVisible(() => canvas.getByRole("status"));
    await expect(canvas.getByRole("status")).toHaveTextContent(
      /Viewing proposal: Summer menu 2027/,
    );
    await expect(
      canvas.getByText(/No changes yet — edits made while viewing/),
    ).toBeVisible();
  },
};

/** Stage-a-change drawer posts through the container mutation. */
export const StageChange: Story = {
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Stage a change" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    // Both required fields validate inline.
    await userEvent.click(drawer.getByRole("button", { name: "Stage change" }));
    await expect(drawer.getByText(/Name the entity/)).toBeVisible();
    await expect(drawer.getByText(/Say what changed/)).toBeVisible();
    await userEvent.type(drawer.getByLabelText("Entity *"), "Iced chai latte");
    await userEvent.type(
      drawer.getByLabelText("What changed *"),
      "new menu item — seasonal",
    );
    await userEvent.click(drawer.getByRole("button", { name: "Stage change" }));
    await waitFor(() => {
      expect(args.onStageChange).toHaveBeenCalledWith("menu", {
        entity: "Iced chai latte",
        kind: expect.any(String) as string,
        tag: "ADD",
        note: "new menu item — seasonal",
      });
    });
    await untilVisible(() =>
      canvas.getByText(/Staged “Iced chai latte” on the proposal/),
    );
  },
};

/** Modify picks the entity from the real graph — no free text, so a typo
 * can't stage a change against something that doesn't exist. */
export const StageModifyPicksRealEntity: Story = {
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Stage a change" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await userEvent.click(drawer.getByRole("button", { name: /Modify an entity/ }));
    // No free-text "Entity" box for Modify — a select of the real 43 nodes instead.
    await expect(drawer.queryByLabelText("Entity *")).not.toBeInstanceOf(
      HTMLInputElement,
    );
    await userEvent.click(drawer.getByRole("button", { name: "Stage change" }));
    await expect(drawer.getByText(/Pick the entity this change touches/)).toBeVisible();
    await userEvent.selectOptions(drawer.getByLabelText("Entity *"), ENTITIES[0].id);
    await userEvent.type(
      drawer.getByLabelText("What changed *"),
      "PCI scope note updated",
    );
    await userEvent.click(drawer.getByRole("button", { name: "Stage change" }));
    await waitFor(() => {
      expect(args.onStageChange).toHaveBeenCalledWith("menu", {
        entity: ENTITIES[0].name,
        kind: ENTITIES[0].kindLabel,
        tag: "MOD",
        note: "PCI scope note updated",
      });
    });
  },
};

/** Staging a relationship uses the from/rel/to fields, not the entity form. */
export const StageRelationship: Story = {
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Stage a change" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    // Switch to the relationship type — the entity form gives way to from/to.
    await userEvent.click(drawer.getByRole("button", { name: /Add a relationship/ }));
    await userEvent.type(drawer.getByLabelText("From entity *"), "Square POS");
    await userEvent.type(drawer.getByLabelText("Relationship *"), "serves");
    await userEvent.type(drawer.getByLabelText("To entity *"), "Sales transactions");
    await userEvent.type(
      drawer.getByLabelText("What changed *"),
      "the POS feeds the sales dataset",
    );
    await userEvent.click(drawer.getByRole("button", { name: "Stage change" }));
    await waitFor(() => {
      expect(args.onStageChange).toHaveBeenCalledWith("menu", {
        entity: "Square POS → serves → Sales transactions",
        kind: "Relationship",
        tag: "ADD",
        note: "the POS feeds the sales dataset",
      });
    });
  },
};

/** Request-changes drawer: a reviewer's note back to the owner (no model edit). */
export const RequestChanges: Story = {
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Request changes" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    // The note is required — sending an empty one shows the error.
    await userEvent.click(drawer.getByRole("button", { name: "Send note" }));
    await expect(drawer.getByText(/Say what needs changing/)).toBeVisible();
    await userEvent.type(
      drawer.getByLabelText("What needs changing *"),
      "Add a data classification to the iced chai entity before this merges.",
    );
    await userEvent.click(drawer.getByRole("button", { name: "Send note" }));
    await waitFor(() => {
      expect(args.onRequestChanges).toHaveBeenCalledWith(
        "menu",
        "Add a data classification to the iced chai entity before this merges.",
        undefined,
      );
    });
    await untilVisible(() =>
      canvas.getByText(/Changes requested — .* notified with your note/),
    );
  },
};

/** The BFF rejecting the staged change surfaces the problem detail inline. */
export const StageChangeError: Story = {
  args: {
    onStageChange: fn(() =>
      Promise.reject(new Error("Proposal 'menu' is merged — its change set is frozen.")),
    ),
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: /Menu refresh Q3/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Stage a change" }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    await userEvent.type(drawer.getByLabelText("Entity *"), "Iced chai latte");
    await userEvent.type(drawer.getByLabelText("What changed *"), "new menu item");
    await userEvent.click(drawer.getByRole("button", { name: "Stage change" }));
    await untilVisible(() => drawer.getByText(/its change set is frozen/));
  },
};

/**
 * A CONTRIBUTOR on the proposals surface — the .SPEC.md §2 decision of
 * 2026-07-29: merge and publish are visible, disabled and say who can. Staging
 * stays live, because a Contributor stages.
 */
export const GatedForContributor: Story = {
  args: { gates: { merge: GATE_REASONS.merge, publish: GATE_REASONS.publish } },
};

/** A READER — every write on the surface is gated, nothing is hidden. */
export const GatedForReader: Story = {
  args: {
    gates: {
      stage: GATE_REASONS.stage,
      merge: GATE_REASONS.merge,
      publish: GATE_REASONS.publish,
    },
  },
};
