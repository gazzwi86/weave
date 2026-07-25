import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Button } from "@ui/atoms/Button";

import { SideCard } from "./SideCard";

const meta = {
  title: "Molecules/SideCard",
  component: SideCard,
  args: {
    title: "Model health",
    children: null,
  },
} satisfies Meta<typeof SideCard>;

export default meta;
type Story = StoryObj<typeof meta>;

const healthRow = (label: string, value: string, ok?: boolean) => (
  <div className="flex items-center justify-between py-1.5 text-md text-text-muted border-b border-border-soft last:border-b-0">
    {label}
    <span className={`font-mono text-sm ${ok === true ? "text-success" : "text-text"}`}>
      {value}
    </span>
  </div>
);

/** The Overview health card — icon + key/value rows. */
export const Health: Story = {
  args: {
    icon: "shield",
    children: (
      <>
        {healthRow("Rules pass (SHACL)", "yes", true)}
        {healthRow("OWL consistent", "yes", true)}
        {healthRow("Warnings", "7")}
        {healthRow("Published version", "v14")}
      </>
    ),
  },
};

/** Header actions slot — the Goals card's "+ New goal" button. */
export const WithActions: Story = {
  args: {
    title: "Goals",
    icon: "target",
    actions: <Button variant="ghost">+ New goal</Button>,
    children: (
      <p className="m-0 text-md leading-[1.6] text-text-muted">
        Serve the neighbourhood the best flat white in Northcote — every driver
        card links the actual <span className="font-mono text-xs">influences</span>{" "}
        edges in the graph.
      </p>
    ),
  },
};
