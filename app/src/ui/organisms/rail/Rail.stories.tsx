import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { Icon } from "@ui/atoms/Icon";
import { WeaveMark } from "@ui/atoms/WeaveMark";

import { Rail } from "./Rail";

/* The mock's current rail: Constitution / Activity / Settings (+ logo). */
const sections = [
  { id: "constitution", label: "Constitution", icon: <Icon name="graph" size={19} /> },
  { id: "audit", label: "Activity", icon: <Icon name="scroll" size={19} /> },
  { id: "settings", label: "Settings", icon: <Icon name="gear" size={19} /> },
];

const meta = {
  title: "Organisms/Rail",
  component: Rail,
  args: {
    sections,
    activeId: "constitution",
    onNavigate: fn(),
    logo: <WeaveMark />,
  },
  decorators: [
    (Story) => (
      <div style={{ height: 480 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Rail>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Default state — Constitution section active. */
export const Constitution: Story = {};

/** Settings active — accent bar and soft background follow `activeId`. */
export const SettingsActive: Story = {
  args: { activeId: "settings" },
};

/** A disabled section renders subtle and fires nothing. */
export const WithDisabledSection: Story = {
  args: {
    sections: [
      ...sections,
      {
        id: "wiki",
        label: "Wiki",
        icon: <Icon name="scroll" size={19} />,
        disabled: true,
      },
    ],
  },
};

/** Interaction: clicking a section reports its id — no internal routing. */
export const NavigateInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Activity" }));
    await expect(args.onNavigate).toHaveBeenCalledOnce();
    await expect(args.onNavigate).toHaveBeenCalledWith("audit");
  },
};
