import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";

import modelsJson from "@seed/data/models.json";

import { SettingsBillingTemplate } from "./SettingsBillingTemplate";

const meta = {
  title: "Templates/Settings/SettingsBillingTemplate",
  component: SettingsBillingTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    budget: modelsJson.budget,
    usage30d: modelsJson.usage30d,
  },
} satisfies Meta<typeof SettingsBillingTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    // KPIs are derived sums over the usage rows: 1.24M tokens / 312 runs / 80%.
    await expect(canvas.getByText("1.24M")).toBeVisible();
    await expect(canvas.getByText("312")).toBeVisible();
    await expect(canvas.getByText("80%")).toBeVisible();
    await expect(canvas.getByText("Constitution")).toBeVisible();
    // Regroup by user.
    await userEvent.click(canvas.getByRole("button", { name: "User" }));
    await expect(canvas.getByText("Gareth Williams")).toBeVisible();
    expect(canvas.queryByText("Constitution")).toBeNull();
  },
};
