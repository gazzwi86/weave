import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ChatBubble } from "./ChatBubble";
import { ChatInput } from "./ChatInput";
import { ChatThread } from "./ChatThread";
import { DisclosureBanner } from "./DisclosureBanner";

/* The kitchen-prep laddering session from the mock (IV_SESSION excerpt). */
const sessionMessages = (
  <>
    <ChatBubble role="assistant">
      Hi Jordan — quick heads-up before we start: <b>I’m Weave’s interviewer, an AI.</b>{" "}
      Gareth asked me to capture how kitchen prep actually runs. About 15 minutes, stop
      any time, and you can flag anything as off-record. OK to start?
    </ChatBubble>
    <ChatBubble role="user">Yep, go for it.</ChatBubble>
    <ChatBubble role="assistant">
      Concrete anchor first — not the general case, an actual instance:{" "}
      <b>walk me through yesterday’s prep</b>, from walking in to service-ready. What was
      the very first thing you did?
    </ChatBubble>
    <ChatBubble role="user">
      Grabbed the PAR sheet and did the counts lap — fridge temps get done on the same
      lap. Then knife work, in order of whatever the sheet said was short.
    </ChatBubble>
    <ChatBubble role="assistant">
      You did counts before any knife work. <b>Why does that order matter?</b>
    </ChatBubble>
  </>
);

const meta = {
  title: "Molecules/Chat/ChatThread",
  component: ChatThread,
  args: {
    label: "Interview session — Kitchen prep",
    children: sessionMessages,
  },
  decorators: [
    (Story) => (
      <div
        style={{
          width: 460,
          height: 380,
          display: "flex",
          flexDirection: "column",
          border: "1px solid var(--color-border)",
          borderRadius: "var(--radius-lg)",
          background: "var(--color-surface)",
          overflow: "hidden",
        }}
      >
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ChatThread>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The in-progress kitchen-prep session, mid-laddering. */
export const Session: Story = {};

/** Streaming placeholder — the three-dot typing indicator (mock `.cp-typing`). */
export const Typing: Story = {
  args: { typing: true },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("status", { name: "Assistant is typing" }),
    ).toBeInTheDocument();
  },
};

/** Once the reply's own tokens start arriving, the dots give way to the text
 * being written — swapped for the real transcript entry on the terminal
 * `reply` event (interviews/page.tsx). */
export const StreamingReply: Story = {
  args: { typing: true, draftText: "You did counts before any knife work. Why" },
  play: async ({ canvas }) => {
    const draft = canvas.getByRole("status", { name: "Assistant is replying" });
    await expect(draft).toHaveTextContent("Why");
    await expect(
      canvas.queryByRole("status", { name: "Assistant is typing" }),
    ).not.toBeInTheDocument();
  },
};

/** The full interview surface: disclosure banner, thread, chips, input bar. */
export const FullInterviewSurface: Story = {
  render: (args) => (
    <>
      <div style={{ padding: "12px 12px 0" }}>
        <DisclosureBanner>
          <b>You’re talking to Weave’s interviewer — an AI.</b> Your answers feed the
          model and the wiki as staged, reviewable changes with your name attached.
        </DisclosureBanner>
      </div>
      <ChatThread {...args} />
      <div style={{ padding: "10px 16px 14px" }}>
        <ChatInput onSubmit={fn()} placeholder="Answer as Jordan…" />
      </div>
    </>
  ),
};
