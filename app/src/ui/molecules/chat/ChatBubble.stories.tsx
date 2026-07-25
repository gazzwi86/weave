import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { ChatBubble } from "./ChatBubble";

const meta = {
  title: "Molecules/Chat/ChatBubble",
  component: ChatBubble,
  decorators: [
    (Story) => (
      <div style={{ width: 420, display: "flex", flexDirection: "column" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ChatBubble>;

export default meta;
type Story = StoryObj<typeof meta>;

/** SME reply (mock `.cp-msg.user`) — accent-tinted, right-aligned. */
export const User: Story = {
  args: {
    role: "user",
    children:
      "Grabbed the PAR sheet and did the counts lap — fridge temps get done on the same lap. Then knife work, in order of whatever the sheet said was short.",
  },
};

/** Interviewer turn (mock `.cp-msg.ai`) — surface, left-aligned, bold emphasis. */
export const Assistant: Story = {
  args: {
    role: "assistant",
    children: (
      <>
        You did counts before any knife work. <b>Why does that order matter?</b>
      </>
    ),
  },
};

/** Transcript variant — mono provenance kicker (utterance id) above the text. */
export const WithUtteranceLabel: Story = {
  args: {
    role: "user",
    label: "Ben Melbourne · b1",
    children:
      "Base par is average daily usage times lead time plus one buffer day. I recompute the averages monthly from MarketMan.",
  },
};

/** A mutation card rides inside the bubble via the children slot — the card
 *  component is owned by the mutation-card agent; any ReactNode works. */
export const WithMutationCardSlot: Story = {
  args: {
    role: "assistant",
    children: (
      <>
        <p style={{ margin: "0 0 8px" }}>
          That sounds like an unwritten rule worth keeping — staged for review:
        </p>
        <div
          style={{
            border: "1px solid var(--color-border-strong)",
            borderRadius: "var(--radius-lg)",
            padding: "10px 12px",
            background: "var(--color-raised)",
          }}
        >
          <b style={{ color: "var(--color-text)" }}>
            ADD constraint — escalation: ~$50 / allergen → chef
          </b>
        </div>
      </>
    ),
  },
};
