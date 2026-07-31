import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import activityJson from "@seed/data/activity.json";
import graphJson from "@seed/data/graph.json";
import interviewsJson from "@seed/data/interviews.json";
import termsJson from "@seed/data/terms.json";
import type { Activity } from "@/lib/schemas/activity";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { InterviewsResponse } from "@/lib/schemas/interviews";
import type { Term } from "@/lib/schemas/terms";

import { GlossaryTemplate, type GlossaryEntityRef } from "./GlossaryTemplate";
import { GATE_REASONS } from "../permissions";

/* Bellbird fixtures — the same JSON the BFF serves; coverage derived the same
 * way the /api/v1/glossary route derives it (terms × graph nodes). */
const TERMS = termsJson as unknown as Term[];
const GRAPH = graphJson as unknown as ExploreGraphResponse;
const COVERED = new Set(TERMS.flatMap((t) => t.entities));
const GAPS = GRAPH.nodes
  .filter((n) => !COVERED.has(n.id))
  .map((n) => ({ id: n.id, name: n.name, kind: n.kind }));
const ACTIVITY = (activityJson as unknown as { log: Activity[] }).log;
const CLAIMS = (interviewsJson as unknown as InterviewsResponse).results.claims;
const ENTITIES: Partial<Record<string, GlossaryEntityRef>> = Object.fromEntries(
  GRAPH.nodes.map((n) => [
    n.id,
    {
      label: n.name,
      color: GRAPH.kinds[n.kind].color,
      kindLabel: GRAPH.kinds[n.kind].label,
    },
  ]),
);

const meta = {
  title: "Templates/GlossaryTemplate",
  component: GlossaryTemplate,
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
    terms: TERMS,
    gaps: GAPS,
    entities: ENTITIES,
    totalEntities: GRAPH.nodes.length,
    onOpenEntity: fn(),
    onViewGapsOnCanvas: fn(),
    onCreateTerm: fn(() => Promise.resolve()),
    onConfirmTerm: fn(() => Promise.resolve()),
    activity: ACTIVITY,
    claims: CLAIMS,
    onOpenProvenance: fn(),
  },
} satisfies Meta<typeof GlossaryTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Dictionary view: derived gap chip, honest paging, alphabet + search facets. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Derived numbers: gap chip and coverage counts come from terms × graph.
    await expect(
      canvas.getByText(`${String(GAPS.length)} entities have no matching term — review`),
    ).toBeVisible();
    await expect(
      canvas.getByText(
        `${String(GRAPH.nodes.length - GAPS.length)} of ${String(GRAPH.nodes.length)} entities have a term`,
      ),
    ).toBeVisible();
    // Honest paging over the full slice.
    await expect(
      canvas.getByText(`Showing 1–20 of ${String(TERMS.length)}`),
    ).toBeVisible();
    // Alphabet facet narrows the table (count derived from the same fixture).
    const tz = TERMS.filter((t) => /^[t-z]/i.test(t.term)).length;
    await userEvent.click(canvas.getByRole("button", { name: "T–Z" }));
    await expect(
      canvas.getByText(`Showing 1–${String(tz)} of ${String(tz)}`),
    ).toBeVisible();
    // Search matches altLabels too ("Filter" → Batch brew).
    await userEvent.click(canvas.getByRole("button", { name: "All" }));
    await userEvent.type(canvas.getByRole("searchbox"), "filter");
    await expect(canvas.getByText("Showing 1–1 of 1")).toBeVisible();
    await expect(canvas.getByText("Batch brew")).toBeVisible();
  },
};

/** Term drawer: SKOS fields, entity jump, and the unconfirmed → confirm flow. */
export const TermDrawer: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText("Allergen matrix"));
    const drawer = canvasElement.querySelector<HTMLElement>("dialog[open]");
    if (drawer === null) throw new Error("drawer did not open");
    const scoped = within(drawer);
    // Entrance keyframes start at opacity 0 — waitFor visibility.
    await waitFor(async () => {
      await expect(scoped.getByText("unconfirmed")).toBeVisible();
    });
    // Entity chip jumps to the canvas with the node id.
    await userEvent.click(scoped.getByRole("button", { name: /Food safety 3\.2\.2A/ }));
    await expect(args.onOpenEntity).toHaveBeenCalledWith("con-food");
    // Steward sign-off — PATCH .../confirm, then the toast + the query
    // invalidation (owned by the container, not this template) is what flips
    // the row's status; this template only proves the call and the toast.
    await userEvent.click(scoped.getByRole("button", { name: "Confirm term" }));
    await expect(args.onConfirmTerm).toHaveBeenCalledWith("Allergen matrix");
    await waitFor(async () => {
      await expect(
        canvas.getByText(/“Allergen matrix” confirmed — it's now part of the published/),
      ).toBeVisible();
    });
  },
};

/** A CONTRIBUTOR: base gate is fine (stage), but Confirm is Steward-and-up —
 * visible, disabled, names who to ask. */
export const GatedConfirmForContributor: Story = {
  args: { gates: { glossaryConfirm: GATE_REASONS.glossaryConfirm } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText("Allergen matrix"));
    const drawer = canvasElement.querySelector<HTMLElement>("dialog[open]");
    if (drawer === null) throw new Error("drawer did not open");
    const scoped = within(drawer);
    await waitFor(async () => {
      const button = scoped.getByRole("button", { name: "Confirm term" });
      await expect(button).toHaveAttribute("aria-disabled", "true");
    });
    // Same entrance-keyframe race `TermDrawer` above waits out — the drawer
    // starts at opacity 0, so the note isn't reliably visible the instant
    // after the button's aria-disabled check resolves.
    await waitFor(async () => {
      await expect(scoped.getByText(GATE_REASONS.glossaryConfirm)).toBeVisible();
    });
  },
};

/** T3-glossary: "+ New term" opens an aside (not a modal), validates, and
 * posts via `onCreateTerm` — a real create path instead of the Explore detour. */
export const NewTermFlow: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "+ New term" }));
    const drawer = canvasElement.querySelector<HTMLElement>("dialog[open]");
    if (drawer === null) throw new Error("drawer did not open");
    const scoped = within(drawer);
    await waitFor(async () => {
      await expect(scoped.getByText("New term")).toBeVisible();
    });
    // Empty submit — inline validation, no call.
    await userEvent.click(scoped.getByRole("button", { name: "Create term" }));
    await expect(scoped.getByText("Give the term a name.")).toBeVisible();
    await expect(args.onCreateTerm).not.toHaveBeenCalled();
    // Filled submit — posts via onCreateTerm and closes on success.
    await userEvent.type(scoped.getByLabelText("Term *"), "Pour-over ratio");
    await userEvent.type(
      scoped.getByLabelText("Definition *"),
      "Coffee-to-water ratio for a manual pour-over brew.",
    );
    await userEvent.click(scoped.getByRole("button", { name: "Create term" }));
    await expect(args.onCreateTerm).toHaveBeenCalledWith(
      expect.objectContaining({ term: "Pour-over ratio", broader: "", entities: [] }),
    );
    await waitFor(() => {
      expect(canvasElement.querySelector<HTMLElement>("dialog[open]")).toBeNull();
    });
  },
};

/**
 * Council review item 20: the sign-off decision and its evidence used to live on
 * different screens. The drawer now carries the PROV-O record — agent, time and
 * the prompt the agent followed — beside Confirm.
 */
export const TermEvidence: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText("Par level"));
    const drawer = canvasElement.querySelector<HTMLElement>("dialog[open]");
    if (drawer === null) throw new Error("drawer did not open");
    const scoped = within(drawer);
    await waitFor(async () => {
      await expect(scoped.getByText("Evidence")).toBeVisible();
    });
    // Confidence comes from the interview claim that proposed this term — a real
    // number in the fixture, never invented when one is absent.
    await expect(scoped.getByRole("progressbar", { name: "Confidence" })).toHaveAttribute(
      "aria-valuenow",
      "95",
    );
    await expect(scoped.getByText(/Term confirmed/)).toBeVisible();
    await userEvent.click(
      scoped.getByRole("button", { name: "Open in the activity ledger" }),
    );
    await expect(args.onOpenProvenance).toHaveBeenCalledWith("act-010");
  },
};

/** A term with no scored claim says so, rather than showing a blank bar. */
export const TermEvidenceMissing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText("Day dot"));
    const drawer = canvasElement.querySelector<HTMLElement>("dialog[open]");
    if (drawer === null) throw new Error("drawer did not open");
    const scoped = within(drawer);
    await waitFor(async () => {
      await expect(
        scoped.getByText("No confidence score recorded for this term."),
      ).toBeVisible();
    });
    // Unconfirmed, so it is attributed to the batch AI draft run — and labelled
    // as a batch record so it is not mistaken for evidence about this term.
    await expect(scoped.getByText(/Batch run/)).toBeVisible();
  },
};

/** A READER: "+ New term" is visible, disabled, and names the role that can. */
export const GatedForReader: Story = {
  args: { gates: { glossary: GATE_REASONS.glossary } },
};
