import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { Button } from "./Button";
import { PermissionNote, gated } from "./PermissionNote";

const meta = {
  title: "Atoms/PermissionNote",
  component: PermissionNote,
  args: { id: "gate-demo" },
} satisfies Meta<typeof PermissionNote>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The reason a Contributor cannot merge, as it reads on the proposals surface. */
export const Merge: Story = {
  args: { reason: "A Steward merges proposals — ask an Owner for the role." },
};

/** Allowed: nothing renders at all, so no layout is reserved for it. */
export const Allowed: Story = { args: { reason: undefined } };

/**
 * The pair, the way every gated surface uses it: an `aria-disabled` control that
 * is STILL FOCUSABLE, described by a VISIBLE reason. The play function is the
 * regression net for both halves — reachable by keyboard, and inert.
 */
export const GatedControl: StoryObj<typeof Button> = {
  render: () => {
    const reason = "A Steward merges proposals — ask an Owner for the role.";
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, width: 320 }}>
        <Button
          variant="gradient"
          size="md"
          {...gated(reason, "gate-demo")}
          onClick={fn()}
        >
          Merge into main
        </Button>
        <PermissionNote id="gate-demo" reason={reason} />
      </div>
    );
  },
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole("button", { name: "Merge into main" });
    // Not `disabled`: a disabled button leaves the tab order and takes its
    // explanation with it. Tab must land on it.
    await userEvent.tab();
    await expect(button).toHaveFocus();
    await expect(button).toHaveAttribute("aria-disabled", "true");
    // The reason is real text in the document, not a title attribute.
    await expect(canvas.getByText(/A Steward merges proposals/)).toBeVisible();
    await expect(button).toHaveAccessibleDescription(/A Steward merges proposals/);
  },
};
