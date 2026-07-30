import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import interviewsJson from "@seed/data/interviews.json";
import type { InterviewsResponse } from "@/lib/schemas/interviews";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { InterviewsTemplate } from "./InterviewsTemplate";
import { GATE_REASONS } from "../permissions";

const DATA = interviewsJson as unknown as InterviewsResponse;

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
    requests: DATA.requests,
    session: DATA.session,
    results: DATA.results,
    smeOptions: ["Matty Young", "Shelley Hamer", "Jordan Barnard", "Liam Chapman"],
    proposals: [{ id: "menu", name: "Menu refresh Q3" }],
    onOpenWikiDraft: fn(),
  },
} satisfies Meta<typeof InterviewsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RequestList: Story = {
  play: async ({ canvas, userEvent }) => {
    // Status pills and derived claim counts from the interviews slice.
    await expect(canvas.getByText("in progress")).toBeInTheDocument();
    await expect(canvas.getByText("8 extracted")).toBeInTheDocument();
    // Sent rows explain themselves rather than opening.
    await userEvent.click(canvas.getByText("What breaks on a busy Saturday"));
    await waitFor(() =>
      expect(
        canvas.getByText(/Waiting on Matty Young and Shelley Hamer/),
      ).toBeInTheDocument(),
    );
  },
};

export const LiveSession: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Kitchen prep — how it really runs"));
    // Disclosure + beat rail: session sits mid-laddering-loop.
    await expect(
      canvas.getByText(/You’re talking to Weave’s interviewer/),
    ).toBeInTheDocument();
    await expect(canvas.getByText(/Laddering loop · now/)).toBeInTheDocument();
    // Answering advances the session to the teach-back beat.
    await userEvent.type(
      canvas.getByLabelText("Answer"),
      "I win — the sheet can’t see the weather.{enter}",
    );
    await expect(canvas.getByText(/Teach-back · now/)).toBeInTheDocument();
    await expect(canvas.getByText(/What did I get wrong\?/)).toBeInTheDocument();
  },
};

export const CompletedResults: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Par-level ownership & review cadence"));
    // Six claims, each with provenance; conflict card shows both sides.
    await expect(
      canvas.getAllByRole("button", { name: "↳ source utterance" }),
    ).toHaveLength(8);
    await expect(
      canvas.getByText(/Two SMEs disagree — Who owns setting par levels\?/),
    ).toBeInTheDocument();
    // Source jump highlights the matching transcript bubble.
    await userEvent.click(
      canvas.getAllByRole("button", { name: "↳ source utterance" })[0],
    );
    await expect(canvas.getByText("Ben Melbourne · b5")).toBeInTheDocument();
    // Delphi action files a follow-up round and resolves into a chip.
    await userEvent.click(canvas.getByRole("button", { name: "Start a Delphi round" }));
    await expect(
      canvas.getByText("✓ Delphi round 2 sent to both SMEs"),
    ).toBeInTheDocument();
    // Send-to-proposal footer derives its counts from the claims.
    await userEvent.click(
      canvas.getByRole("button", { name: "Send 6 claims to proposal" }),
    );
    await expect(canvas.getByText(/✓ Sent — on “Menu refresh Q3”/)).toBeInTheDocument();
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
    // Validation blocks an empty request.
    await userEvent.click(dialog.getByRole("button", { name: "Send request" }));
    await expect(dialog.getByText(/A topic is required/)).toBeInTheDocument();
    await expect(dialog.getByText(/Pick at least one SME/)).toBeInTheDocument();
    // Goal change re-suggests techniques from the elicitation table.
    await userEvent.selectOptions(dialog.getByLabelText("Goal"), "risks");
    // Chip + its tooltip heading both carry the technique name.
    await expect(dialog.getAllByText("Pre-mortem").length).toBeGreaterThan(0);
    // Fill and send — the list gains a "sent just now" row.
    await userEvent.type(dialog.getByLabelText("Topic"), "Coffee waste on Mondays");
    await userEvent.click(dialog.getByText("Shelley Hamer"));
    await userEvent.click(dialog.getByRole("button", { name: "Send request" }));
    await waitFor(() =>
      expect(canvas.getByText("Coffee waste on Mondays")).toBeInTheDocument(),
    );
    await expect(canvas.getByText("sent just now")).toBeInTheDocument();
  },
};

export const NoRequests: Story = {
  args: { requests: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No interviews yet")).toBeInTheDocument();
  },
};

/** A READER: "New interview" is visible, disabled, and names the role. */
export const GatedForReader: Story = {
  args: { gates: { interview: GATE_REASONS.interview } },
};
