import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { InsightsTemplate } from "./InsightsTemplate";

const meta = {
  title: "Templates/InsightsTemplate",
  component: InsightsTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <ToastProvider>
        <Story />
      </ToastProvider>
    ),
  ],
  args: {
    currentVersion: "v14",
    proposals: [
      { id: "menu", name: "Menu refresh Q3" },
      { id: "loyalty", name: "Loyalty tier rework" },
    ],
    onOpenEntity: fn(),
    onViewCanvas: fn(),
  },
} satisfies Meta<typeof InsightsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // The inferred-links chip is derived from the insight list.
    await expect(canvas.getByText("+5 inferred links")).toBeInTheDocument();
    await expect(
      canvas.getByText(/no unsatisfiable\s+types in the v14 graph/),
    ).toBeInTheDocument();
    // Why expands the justification; step links jump to Explore.
    await userEvent.click(canvas.getAllByRole("button", { name: "Why" })[0]);
    await expect(
      canvas.getByText(/Justification — minimal axiom set/),
    ).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Food safety 3.2.2A →" }));
    await expect(args.onOpenEntity).toHaveBeenCalledWith("con-food");
  },
};

export const ApplyFlow: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getAllByRole("button", { name: "Apply" })[3]);
    const dialog = await waitFor(() => {
      const el = document.querySelector("dialog[open]");
      if (!el) throw new Error("drawer not open");
      return within(el as HTMLElement);
    });
    await expect(
      dialog.getByText(/“Sales transactions contains PCI data”/),
    ).toBeInTheDocument();
    await expect(dialog.getByLabelText("Proposal")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Apply as ADD change" }));
    await waitFor(() =>
      expect(
        canvas.getByText(/Added to proposal “Menu refresh Q3” as an ADD change./),
      ).toBeInTheDocument(),
    );
  },
};

export const RunAgain: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Run again" }));
    await waitFor(() =>
      expect(canvas.getByText(/Reasoner re-run on the v14 graph/)).toBeInTheDocument(),
    );
  },
};

export const NothingInferred: Story = {
  args: { insights: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Nothing inferred")).toBeInTheDocument();
    await expect(canvas.getByText("+0 inferred links")).toBeInTheDocument();
  },
};
