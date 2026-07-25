import { useState } from "react";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { Drawer, type DrawerSize } from "./Drawer";

const GHOST_BTN =
  "inline-flex h-[26px] items-center rounded-sm border border-border-strong px-[9px] text-[12px] font-semibold text-text-muted hover:text-text";
const LINE_BTN =
  "rounded-[7px] border border-border-strong bg-hover px-3.5 py-2 text-md font-semibold text-text";
const GRAD_BTN =
  "rounded-[7px] bg-accent-gradient px-4 py-2 text-md font-semibold text-on-accent";

/** Demo harness — trigger + drawer with mock edit-drawer content. */
function DrawerDemo({
  size = "md",
  onSave,
}: Readonly<{ size?: DrawerSize; onSave?: () => void }>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={GHOST_BTN} onClick={() => setOpen(true)}>
        Edit type
      </button>
      <Drawer
        open={open}
        title="Edit type — Process"
        size={size}
        icon={
          <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-kind-process/15 text-kind-process">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            </svg>
          </span>
        }
        footer={
          <>
            <button
              type="button"
              className={LINE_BTN}
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={GRAD_BTN}
              onClick={() => {
                onSave?.();
                setOpen(false);
              }}
            >
              Save changes
            </button>
          </>
        }
        onClose={() => setOpen(false)}
      >
        <div className="flex flex-col gap-4 text-md text-text-muted">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-text">Label</span>
            <input
              defaultValue="Morning prep"
              className="rounded-md border border-border-strong bg-raised px-3 py-2 text-md text-text outline-none focus:border-accent"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-text">Description</span>
            <textarea
              rows={3}
              defaultValue="Everything the kitchen does before doors open — batch bakes, par checks, station setup."
              className="resize-none rounded-md border border-border-strong bg-raised px-3 py-2 text-md text-text outline-none focus:border-accent"
            />
          </label>
          <p className="text-sm leading-[1.5] text-text-subtle">
            Changes are staged onto your working draft and appear in the audit
            trail with provenance.
          </p>
        </div>
      </Drawer>
    </>
  );
}

const meta = {
  title: "Organisms/Feedback/Drawer",
  component: DrawerDemo,
  args: { onSave: fn() },
} satisfies Meta<typeof DrawerDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Open → header/body visible → close button → focus returns to the opener. */
export const OpenClose: Story = {
  play: async ({ canvas, userEvent }) => {
    const trigger = canvas.getByRole("button", { name: "Edit type" });
    await userEvent.click(trigger);
    const dialog = canvas.getByRole("dialog");
    // waitFor: the slide-in entrance animation starts at opacity 0
    await waitFor(() =>
      expect(
        within(dialog).getByRole("heading", { name: "Edit type — Process" }),
      ).toBeVisible(),
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/** Footer action closes the drawer and reports the save. */
export const SaveFromFooter: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit type" }));
    const dialog = canvas.getByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await expect(args.onSave).toHaveBeenCalledOnce();
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull());
  },
};

/** `.drawer` at 480px — the publish/rule drawer width. */
export const Large: Story = { args: { size: "lg" } };

/** `.drawer.doc` at 640px — the wide governance document viewer. */
export const Document: Story = { args: { size: "xl" } };
