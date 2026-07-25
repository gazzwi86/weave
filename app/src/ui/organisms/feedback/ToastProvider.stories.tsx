import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor } from "storybook/test";

import { ToastProvider, useToast } from "./ToastProvider";

const GHOST_BTN =
  "inline-flex h-[26px] items-center gap-1.5 rounded-sm border border-border-strong bg-transparent px-[9px] text-[12px] font-semibold text-text-muted hover:text-text";

/** Demo harness — buttons firing the mock's three toast types. */
function ToastDemo({ onUndo }: Readonly<{ onUndo?: () => void }>) {
  const { toast } = useToast();
  return (
    <div className="flex gap-2">
      <button
        type="button"
        className={GHOST_BTN}
        onClick={() =>
          toast(
            "success",
            "Draft term “Par level” created — unconfirmed until a steward signs it off.",
          )
        }
      >
        Show success
      </button>
      <button
        type="button"
        className={GHOST_BTN}
        onClick={() => toast("error", "Couldn’t save “Compact density” — try again.")}
      >
        Show error
      </button>
      <button
        type="button"
        className={GHOST_BTN}
        onClick={() =>
          toast("info", "Marked as read.", {
            actionLabel: "Undo",
            onAction: onUndo,
          })
        }
      >
        Show action
      </button>
    </div>
  );
}

const meta = {
  title: "Organisms/Feedback/Toasts",
  component: ToastDemo,
  args: { onUndo: fn() },
  decorators: [
    (Story) => (
      <ToastProvider>
        <Story />
      </ToastProvider>
    ),
  ],
} satisfies Meta<typeof ToastDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** `.toast.success` — green icon tile, glass card, bottom-right stack. */
export const Success: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show success" }));
    // waitFor: the fly-up entrance animation starts at opacity 0
    await waitFor(() =>
      expect(canvas.getByText(/Draft term “Par level” created/)).toBeVisible(),
    );
  },
};

/** `.toast.error` — red icon tile, used for save failures (settings revert path). */
export const ErrorToast: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show error" }));
    await waitFor(() =>
      expect(canvas.getByText(/Couldn’t save/)).toBeVisible(),
    );
  },
};

/** Action toast: clicking the accent action dismisses the toast, then runs the callback. */
export const WithAction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show action" }));
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(args.onUndo).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(canvas.queryByText("Marked as read.")).toBeNull(),
    );
  },
};

/** Queueing: repeated calls stack newest-last, all announced via one polite live region. */
export const Stacked: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show success" }));
    await userEvent.click(canvas.getByRole("button", { name: "Show error" }));
    await waitFor(() => {
      expect(canvas.getByText(/Draft term “Par level” created/)).toBeVisible();
      expect(canvas.getByText(/Couldn’t save/)).toBeVisible();
    });
  },
};

/** Manual dismiss via the × button removes the toast after its exit animation. */
export const Dismiss: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show error" }));
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    await waitFor(() =>
      expect(canvas.queryByText(/Couldn’t save/)).toBeNull(),
    );
  },
};
