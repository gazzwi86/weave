import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { WeaveMark } from "./WeaveMark";

const meta = {
  title: "Atoms/WeaveMark",
  component: WeaveMark,
} satisfies Meta<typeof WeaveMark>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Rail size (26px). */
export const Default: Story = {};

/** Sign-out card size (44px) — two marks on one canvas proves id isolation. */
export const CardSize: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <WeaveMark size={44} />
      <WeaveMark size={26} />
    </div>
  ),
};
