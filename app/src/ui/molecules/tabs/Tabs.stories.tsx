import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { expect, fn } from "storybook/test";

import { Tabs } from "./Tabs";
import type { TabsProps } from "./Tabs";

const GOV_TABS = [
  { id: "docs", label: "Documents" },
  { id: "statements", label: "Statements" },
  { id: "rules", label: "Rules" },
];

const meta = {
  title: "Molecules/Tabs",
  component: Tabs,
  args: {
    tabs: GOV_TABS,
    activeId: "docs",
    onChange: fn(),
    label: "Governance",
  },
} satisfies Meta<typeof Tabs>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Governance underline tabs, second tab active. */
export const Static: Story = {
  args: { activeId: "statements" },
};

function ControlledTabs(props: Readonly<TabsProps>) {
  const [activeId, setActiveId] = useState(props.activeId);
  return (
    <Tabs
      {...props}
      activeId={activeId}
      onChange={(id) => {
        setActiveId(id);
        props.onChange(id);
      }}
    />
  );
}

/** Click + arrow-key roving-tabindex interaction (automatic activation). */
export const Interaction: Story = {
  render: (args) => <ControlledTabs {...args} />,
  play: async ({ args, canvas, userEvent }) => {
    const statements = canvas.getByRole("tab", { name: "Statements" });
    await userEvent.click(statements);
    await expect(args.onChange).toHaveBeenCalledWith("statements");
    await expect(statements).toHaveAttribute("aria-selected", "true");
    // only the active tab is in the tab order
    await expect(canvas.getByRole("tab", { name: "Documents" })).toHaveAttribute(
      "tabindex",
      "-1",
    );
    // ArrowRight moves focus and selects the next tab
    await userEvent.keyboard("{ArrowRight}");
    const rules = canvas.getByRole("tab", { name: "Rules" });
    await expect(rules).toHaveFocus();
    await expect(args.onChange).toHaveBeenCalledWith("rules");
    // wraps from the end back to the start
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: "Documents" })).toHaveFocus();
  },
};
