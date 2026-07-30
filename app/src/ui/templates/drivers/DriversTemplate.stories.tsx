import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor, within } from "storybook/test";

import type { EntityRef } from "@ui/molecules/goal-card/chips";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import goalsJson from "@seed/data/goals.json";
import graphJson from "@seed/data/graph.json";
import { deriveDrivers } from "@/lib/schemas/drivers";
import type { Goal } from "@/lib/schemas/drivers";
import type { Graph } from "@/lib/schemas/graph";

import { DriversTemplate } from "./DriversTemplate";
import type { GoalOptionGroup } from "./GoalDrawer";

/* Bellbird fixtures — the same JSON the BFF serves; drivers derived by the same
 * deriveDrivers() the /api/v1/drivers handler uses. */
const GRAPH = graphJson as unknown as Graph;
const GOALS = goalsJson as unknown as Goal[];

const DRIVERS = deriveDrivers(GRAPH);

const CHIP_REFS: Partial<Record<string, EntityRef>> = Object.fromEntries(
  GRAPH.nodes.map((n) => [n.id, { name: n.name, color: GRAPH.kinds[n.kind].color }]),
);

const LINK_GROUPS: GoalOptionGroup[] = Object.entries(GRAPH.strata).map(
  ([stratumId, stratum]) => ({
    label: stratum.label,
    options: GRAPH.nodes
      .filter((n) => n.kind !== "constraint" && GRAPH.kinds[n.kind].stratum === stratumId)
      .map((n) => ({ id: n.id, name: n.name })),
  }),
);

/** Entrance keyframes (drawers, modals, toasts) start at opacity 0 —
 * visibility assertions must waitFor or they race the animation. */
const untilVisible = async (get: () => HTMLElement) => {
  await waitFor(async () => {
    await expect(get()).toBeVisible();
  });
};

const meta = {
  title: "Templates/DriversTemplate",
  component: DriversTemplate,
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
    drivers: DRIVERS,
    goals: GOALS,
    chipRefs: CHIP_REFS,
    linkGroups: LINK_GROUPS,
  },
} satisfies Meta<typeof DriversTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Drivers derived from constraints — one initiative reads as a Driver, the
 * rest as Constraints; goals show their resolved chips. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Goals & drivers")).toBeVisible();
    // Rendered as the driver-card title AND a goal-link <option> — assert presence, not uniqueness.
    expect(canvas.getAllByText("PCI-DSS compliance").length).toBeGreaterThan(0);
    // Only "Loyalty growth initiative" matches /initiative|growth/ → 1 Driver, 3 Constraints.
    // "Driver" also renders as the GoalDrawer field label, so assert the unambiguous
    // Constraint pills (no drawer collision) + the driver card by name.
    expect(canvas.getAllByText("Constraint")).toHaveLength(3);
    expect(canvas.getAllByText("Loyalty growth initiative").length).toBeGreaterThan(0);
    // Goal from goals.json + its resolved chips.
    await expect(canvas.getByText("5,000 loyalty members by Q4")).toBeVisible();
    await expect(
      canvas.getByText("active members in the loyalty ledger ≥ 5,000"),
    ).toBeVisible();
    // Chip resolution: the goal links to the loyalty platform (also a
    // realized-by chip on the driver card) — so at least one appears.
    expect(canvas.getAllByText("Loyalty platform").length).toBeGreaterThan(0);
  },
};

/** New goal: the form is the aside drawer (batch3-4), name required. */
export const AddGoal: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: /New goal/ }));
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    // Name is required.
    await userEvent.click(drawer.getByRole("button", { name: "Add goal" }));
    await expect(drawer.getByText("Give the goal a name.")).toBeVisible();
    await userEvent.type(drawer.getByLabelText("Goal"), "Open the second site by 2027");
    await userEvent.click(drawer.getByRole("button", { name: "Add goal" }));
    await untilVisible(() =>
      canvas.getByText(/Goal “Open the second site by 2027” added/),
    );
    await expect(canvas.getByText("Open the second site by 2027")).toBeVisible();
  },
};

/** Edit goal: the edit icon opens the drawer prefilled; save updates in place. */
export const EditGoal: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole("button", { name: "Edit goal 5,000 loyalty members by Q4" }),
    );
    await untilVisible(() => body.getByRole("dialog"));
    const drawer = within(body.getByRole("dialog"));
    const nameInput = drawer.getByLabelText("Goal");
    await expect(nameInput).toHaveValue("5,000 loyalty members by Q4");
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "6,000 loyalty members by Q4");
    await userEvent.click(drawer.getByRole("button", { name: "Save goal" }));
    await untilVisible(() =>
      canvas.getByText(/Goal “6,000 loyalty members by Q4” updated/),
    );
    await expect(canvas.getByText("6,000 loyalty members by Q4")).toBeVisible();
  },
};

/** Delete goal: routes through the danger ConfirmModal, then an Undo toast. */
export const DeleteGoal: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole("button", { name: "Delete goal Wastage under 4% of food cost" }),
    );
    await untilVisible(() => body.getByRole("dialog"));
    const modal = within(body.getByRole("dialog"));
    await expect(
      modal.getByText(/Delete goal “Wastage under 4% of food cost”/),
    ).toBeVisible();
    await userEvent.click(modal.getByRole("button", { name: "Delete" }));
    await untilVisible(() =>
      canvas.getByText(/Goal “Wastage under 4% of food cost” deleted/),
    );
    await expect(canvas.queryByText("Wastage under 4% of food cost")).toBeNull();
  },
};
