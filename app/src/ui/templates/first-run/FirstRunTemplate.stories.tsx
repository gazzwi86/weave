import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { NO_KEY_REASON } from "@ui/templates/permissions";

import { FirstRunTemplate, type FirstRunStep } from "./FirstRunTemplate";

const STEPS: FirstRunStep[] = [
  {
    id: "import",
    icon: "upload",
    title: "Import a document you already have",
    body: "A price list, a policy, an export. Weave reads it and proposes typed entities with the source passage beside each one — staged, never applied.",
    action: "Open Import",
    // Not gated even with no key: opening Import always works — see
    // FirstRunTemplate.tsx's FirstRunStep doc comment.
    onAction: fn(),
  },
  {
    id: "interview",
    icon: "msg",
    title: "Interview someone who knows the work",
    body: "A ~15-minute AI-run session with an expert turns what only they know into staged claims, each linked to the words it came from.",
    action: "Open Interviews",
    onAction: fn(),
  },
  {
    id: "manual",
    icon: "graph",
    title: "Add the first entity by hand",
    body: "Start on the canvas with one thing you care about — a system, a team, a process — and draw what it touches. No model key needed.",
    action: "Open Explore",
    onAction: fn(),
  },
];

const STEPS_NO_KEY: FirstRunStep[] = STEPS.map((step) =>
  step.id === "interview" ? { ...step, gateReason: NO_KEY_REASON } : step,
);

const meta = {
  title: "Templates/FirstRunTemplate",
  component: FirstRunTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: { workspaceName: "Bellbird Coffee", steps: STEPS, onConnectKey: fn() },
} satisfies Meta<typeof FirstRunTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The genuine first hour: a zero-entity workspace with three ways in. */
export const EmptyWorkspace: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText(/Why every number reads zero/)).toBeVisible();
    const manual = canvas.getByRole("button", { name: "Open Explore" });
    await expect(manual).toBeEnabled();
    await userEvent.click(manual);
    await expect(STEPS[2].onAction).toHaveBeenCalled();
  },
};

/**
 * Empty AND no model key. Interview truly cannot start without a key, so it is
 * gated with a stated reason (`aria-disabled`, never plain `disabled` — see
 * PermissionNote). Import stays live: uploading is real, non-AI work even when
 * extraction can't run yet, the same partial-degradation call as
 * /overview's model-health check. Explore needs no provider at all.
 */
export const EmptyWithoutModelKey: Story = {
  args: { aiDisabled: true, steps: STEPS_NO_KEY },
  play: async ({ canvas }) => {
    const interview = canvas.getByRole("button", { name: "Open Interviews" });
    await expect(interview).toHaveAttribute("aria-disabled", "true");
    await expect(interview).toBeEnabled(); // in the tab order, not `disabled`
    await expect(canvas.getByText(NO_KEY_REASON)).toBeVisible();

    await expect(canvas.getByRole("button", { name: "Open Import" })).not.toHaveAttribute(
      "aria-disabled",
    );
    await expect(canvas.getByRole("button", { name: "Open Explore" })).toBeEnabled();
  },
};
