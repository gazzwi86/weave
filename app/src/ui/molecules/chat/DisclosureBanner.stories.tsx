import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { DisclosureBanner } from "./DisclosureBanner";

const meta = {
  title: "Molecules/Chat/DisclosureBanner",
  component: DisclosureBanner,
  decorators: [
    (Story) => (
      <div style={{ width: 560 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DisclosureBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The interview-session AI-transparency banner (mock `.iv-disclose`). */
export const InterviewDisclosure: Story = {
  args: {
    children: (
      <>
        <b>You’re talking to Weave’s interviewer — an AI.</b> Your answers feed the model
        and the wiki as staged, reviewable changes with your name attached (
        <span className="font-mono" style={{ fontSize: 11 }}>
          prov:wasAttributedTo
        </span>
        ). Flag anything as off-record and it stays out.
      </>
    ),
  },
};
