import { useState } from "react";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ConfirmModal } from "./ConfirmModal";

const GHOST_BTN =
  "inline-flex h-[26px] items-center rounded-sm border border-border-strong px-[9px] text-[12px] font-semibold text-text-muted hover:text-text";

/** Demo harness — a trigger button owning the `open` state, mock-style copy. */
function ConfirmDemo({
  danger = true,
  confirmLabel = "Delete",
  onConfirm,
}: Readonly<{
  danger?: boolean;
  confirmLabel?: string;
  onConfirm?: () => void;
}>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={GHOST_BTN} onClick={() => setOpen(true)}>
        Delete term
      </button>
      <ConfirmModal
        open={open}
        title="Delete term “Par level”?"
        body="Links from 4 related items will be dropped. This can’t be undone in the model — though the audit trail keeps the record of it existing."
        confirmLabel={confirmLabel}
        danger={danger}
        onConfirm={() => onConfirm?.()}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const meta = {
  title: "Organisms/Feedback/ConfirmModal",
  component: ConfirmDemo,
  args: { onConfirm: fn() },
} satisfies Meta<typeof ConfirmDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The full danger flow: open → confirm → callback fires → modal closes. */
export const DangerFlow: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Delete term" }));
    const dialog = canvas.getByRole("dialog");
    // waitFor: the pop-in entrance animation starts at opacity 0
    await waitFor(() => expect(dialog).toBeVisible());
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await expect(args.onConfirm).toHaveBeenCalledOnce();
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull());
  },
};

/** Cancel closes without firing the callback, and focus returns to the opener. */
export const CancelReturnsFocus: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const trigger = canvas.getByRole("button", { name: "Delete term" });
    await userEvent.click(trigger);
    const dialog = canvas.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull());
    await expect(args.onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/** Esc closes via the native <dialog> cancel path. */
export const EscapeCloses: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Delete term" }));
    await waitFor(() => expect(canvas.getByRole("dialog")).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull());
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
};

/** Non-destructive variant — accent gradient confirm, no trash swatch. */
export const NonDanger: Story = {
  args: { danger: false, confirmLabel: "Merge" },
};
