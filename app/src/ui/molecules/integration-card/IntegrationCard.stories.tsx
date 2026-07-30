import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { IntegrationCard } from "./IntegrationCard";
import type { IntegrationCardProps } from "./IntegrationCard";

/* Bellbird's connected systems (src/data/integrations.json). */
const integrations: Omit<IntegrationCardProps, "onAction">[] = [
  {
    name: "Square POS",
    category: "POS",
    monogram: "Sq",
    color: "#4A4A55",
    status: "connected",
    lastSync: "12 min ago",
    description: "Sales, payments & menu items",
  },
  {
    name: "Workday",
    category: "HR",
    monogram: "Wd",
    color: "#F38B00",
    status: "connected",
    lastSync: "1 h ago",
    description: "People, payroll & contracts",
  },
  {
    name: "Vanta",
    category: "Compliance",
    monogram: "Va",
    color: "#6D28D9",
    status: "connected",
    lastSync: "25 min ago",
    description: "Compliance controls & policies",
  },
  {
    name: "MarketMan",
    category: "Inventory",
    monogram: "Mk",
    color: "#F2653A",
    status: "error",
    description: "Stock levels, suppliers & orders",
  },
  {
    name: "Snowflake",
    category: "Warehouse",
    monogram: "Sn",
    color: "#29B5E8",
    status: "available",
    description: "Warehouse tables, schemas & lineage",
  },
  {
    name: "SAP",
    category: "ERP",
    monogram: "SA",
    color: "#1870C5",
    status: "available",
    description: "Finance, procurement & master data",
  },
];

const squarePos = integrations[0];

const meta = {
  title: "Molecules/IntegrationCard",
  component: IntegrationCard,
  args: { ...squarePos, onAction: fn() },
  decorators: [
    (Story) => (
      <div style={{ width: 250 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof IntegrationCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Connected — success dot, last-sync time, Manage action. */
export const Connected: Story = {};

/** Expired auth — warn border, "Auth expired", primary Reconnect. */
export const AuthError: Story = { args: { ...integrations[3] } };

/** Not yet connected — subtle dot, Connect action. */
export const Available: Story = { args: { ...integrations[4] } };

/** The settings grid, statuses mixed (data from integrations.json). */
export const Grid: Story = {
  render: (args) => (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(225px, 1fr))",
        gap: 12,
        width: 760,
      }}
    >
      {integrations.map((integration) => (
        <IntegrationCard key={integration.name} {...args} {...integration} />
      ))}
    </div>
  ),
};

/** The single action fires whatever the status. */
export const ActionInteraction: Story = {
  args: { ...integrations[3] },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("Auth expired")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Reconnect" }));
    await expect(args.onAction).toHaveBeenCalledTimes(1);
  },
};
