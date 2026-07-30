import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import type { SessionDetail } from "@/lib/schemas/interviews";

import { InterviewsTemplate } from "./InterviewsTemplate";
import { GATE_REASONS } from "../permissions";

const SME_OPTIONS = ["Matty Young", "Shelley Hamer", "Jordan Barnard", "Liam Chapman"];

const IN_PROGRESS: SessionDetail = {
  id: "sess-1",
  topic: "Kitchen prep — how it really runs",
  technique: "laddering",
  experimental: false,
  status: "in_progress",
  transcript: [
    { who: "ai", text: "Walk me through this morning's prep, start to finish." },
    { who: "sme", text: "Counts come before knife work — the sheet drives it." },
  ],
  claims: [
    {
      id: "c1",
      sentence: "Prep counts are taken before knife work begins.",
      confidence: 0.86,
      band: "High",
      technique: "laddering",
      utterance: "b1",
      status: "pending",
    },
  ],
};

const COMPLETE: SessionDetail = {
  ...IN_PROGRESS,
  id: "sess-2",
  status: "complete",
  claims: [{ ...IN_PROGRESS.claims[0], status: "confirmed" }],
};

const meta = {
  title: "Templates/InterviewsTemplate",
  component: InterviewsTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <ToastProvider>
        <Story />
      </ToastProvider>
    ),
  ],
  args: {
    smeOptions: SME_OPTIONS,
    session: undefined,
    creating: false,
    onStartSession: fn(),
    sending: false,
    onSend: fn(),
    onClaimAction: fn(),
    onFinish: fn(),
    finishing: false,
    onNewSession: fn(),
  },
} satisfies Meta<typeof InterviewsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoSession: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No interview running")).toBeInTheDocument();
  },
};

export const LiveSession: Story = {
  args: { session: IN_PROGRESS },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(/Prep counts are taken before knife work begins/),
    ).toBeInTheDocument();
    await expect(canvas.getByText("High confidence")).toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Confirm" })).toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Reject" })).toBeInTheDocument();
  },
};

export const CompletedSession: Story = {
  args: { session: COMPLETE, wikiDraft: "# Kitchen prep\n\nCounts come first." },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Session complete")).toBeInTheDocument();
    await expect(canvas.getByText(/Counts come first/)).toBeInTheDocument();
    await expect(canvas.getByText("Confirmed")).toBeInTheDocument();
  },
};

export const NewInterviewFlow: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /New interview/ }));
    const dialog = await waitFor(() => {
      const el = document.querySelector("dialog[open]");
      if (!el) throw new Error("drawer not open");
      return within(el as HTMLElement);
    });
    // Validation blocks an empty topic.
    await userEvent.click(dialog.getByRole("button", { name: "Start interview" }));
    await expect(dialog.getByText(/A topic is required/)).toBeInTheDocument();
    // Experimental techniques say so.
    await userEvent.selectOptions(dialog.getByLabelText("Technique"), "card-sort");
    await expect(dialog.getByText(/untuned/)).toBeInTheDocument();
    // Fill and submit.
    await userEvent.type(dialog.getByLabelText("Topic"), "Coffee waste on Mondays");
    await userEvent.click(dialog.getByRole("button", { name: "Start interview" }));
  },
};

/** A READER: "New interview" is visible, disabled, and names the role. */
export const GatedForReader: Story = {
  args: { gates: { interview: GATE_REASONS.interview } },
};

/** No connected model key: the AI half says so, the rest of the surface stays live. */
export const NoKeyConnected: Story = {
  args: { aiDisabled: true, onConnectKey: fn() },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Connect a model key/)).toBeInTheDocument();
  },
};
