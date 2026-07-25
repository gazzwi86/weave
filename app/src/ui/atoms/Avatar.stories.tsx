import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Avatar } from "./Avatar";

const meta = {
  title: "Atoms/Avatar",
  component: Avatar,
} satisfies Meta<typeof Avatar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** prov:Person — round, raised surface, initials. */
export const Person: Story = { args: { name: "Gareth Williams" } };

/** prov:SoftwareAgent — violet square with sparkles. */
export const AiAgent: Story = { args: { name: "Weave Assistant", variant: "ai" } };

/** SoftwareAgent · MCP — teal square with zap. */
export const McpAgent: Story = { args: { name: "supplier-sync (MCP)", variant: "mcp" } };

export const Sizes: Story = {
  args: { name: "Gareth Williams" },
  render: () => (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <Avatar name="Gareth Williams" size={22} />
      <Avatar name="Priya Patel" size={24} />
      <Avatar name="Weave Assistant" variant="ai" size={30} />
      <Avatar name="supplier-sync" variant="mcp" size={36} />
    </div>
  ),
};
