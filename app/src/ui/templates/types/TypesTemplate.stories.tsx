import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { TypesTemplate } from "./TypesTemplate";
import type { ConnectorRow, TypeRow } from "./TypesTemplate";

// Bellbird slice of the graph meta — counts mirror graph.json's tallies.
const TYPE_ROWS: TypeRow[] = [
  {
    id: "domain",
    label: "Domain",
    color: "#9054FF",
    stratumLabel: "Generics",
    stratumColor: "var(--color-stratum-generics)",
    description:
      "A big area of the business that groups everything under it — e.g. Front of House.",
    solid: "cube",
    properties: [],
    count: 3,
    origin: "built-in",
  },
  {
    id: "driver",
    label: "Driver",
    color: "#E879F9",
    stratumLabel: "Generics",
    stratumColor: "var(--color-stratum-generics)",
    description:
      "Something pushing the business in a direction — an ambition, trend or pressure. E.g. Loyalty growth.",
    solid: "tetra",
    properties: [],
    count: 1,
    origin: "built-in",
  },
  {
    id: "constraint",
    label: "Constraint",
    color: "#FB7185",
    stratumLabel: "Generics",
    stratumColor: "var(--color-stratum-generics)",
    description:
      "A rule the business must not break — a law, regulation or hard policy. E.g. PCI-DSS compliance.",
    solid: "tetra",
    properties: [],
    count: 3,
    origin: "built-in",
  },
  {
    id: "task",
    label: "Task",
    color: "#F59E0B",
    stratumLabel: "Triggers",
    stratumColor: "var(--color-stratum-triggers)",
    description:
      "One unit of work in a flow, done by a person or a system (BPMN task) — e.g. make drink.",
    solid: "cube",
    properties: [],
    count: 4,
    origin: "built-in",
  },
  {
    id: "component",
    label: "Component",
    color: "#38BDF8",
    stratumLabel: "Technology",
    stratumColor: "var(--color-stratum-technology)",
    description: "A system or product we run — e.g. Square POS, Snowflake.",
    solid: "cube",
    properties: [],
    count: 8,
    origin: "built-in",
  },
  {
    id: "dataset",
    label: "Dataset",
    color: "#34D399",
    stratumLabel: "Data",
    stratumColor: "var(--color-stratum-data)",
    description:
      "A governed, published collection of data — e.g. the sales tables everyone reports from.",
    solid: "cube",
    properties: [],
    count: 2,
    origin: "built-in",
  },
  {
    id: "menu-kind",
    label: "Menu section",
    color: "#F472B6",
    stratumLabel: "Data",
    stratumColor: "var(--color-stratum-data)",
    description: "A workspace extension grouping menu items for seasonal planning.",
    solid: "cube",
    properties: [],
    count: 0,
    origin: "custom",
  },
];

const CONNECTOR_ROWS: ConnectorRow[] = [
  {
    id: "owns",
    label: "Owns",
    description: "A domain or actor is accountable for the target.",
    dash: "",
    markerStart: "",
    markerEnd: "arrow",
    weight: "w2",
    count: 9,
  },
  {
    id: "manages",
    label: "Manages",
    description: "A component administers the target data or process.",
    dash: "7 4",
    markerStart: "",
    markerEnd: "arrow",
    weight: "",
    count: 7,
  },
  {
    id: "composed",
    label: "Composed of",
    description: "The whole is made from the part.",
    dash: "",
    markerStart: "diamond",
    markerEnd: "",
    weight: "",
    count: 11,
  },
  {
    id: "realizes",
    label: "Realizes",
    description: "The source makes the target ambition real.",
    dash: "2 4",
    markerStart: "",
    markerEnd: "hollow",
    weight: "",
    count: 3,
  },
];

const meta = {
  title: "Templates/TypesTemplate",
  component: TypesTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <ToastProvider>
        <div style={{ height: "100dvh" }}>
          <Story />
        </div>
      </ToastProvider>
    ),
  ],
  args: {
    kindCount: 21,
    connectorCount: 8,
    searchValue: "",
    onSearchChange: fn(),
    strataChips: [
      { id: "all", label: "All", active: true, dotColor: "var(--color-accent)" },
      { id: "generics", label: "Generics", dotColor: "var(--color-stratum-generics)" },
      { id: "triggers", label: "Triggers", dotColor: "var(--color-stratum-triggers)" },
      {
        id: "technology",
        label: "Technology",
        dotColor: "var(--color-stratum-technology)",
      },
      { id: "data", label: "Data", dotColor: "var(--color-stratum-data)" },
    ],
    onStratumToggle: fn(),
    typeRows: TYPE_ROWS,
    typeTotal: TYPE_ROWS.length,
    page: 1,
    pageSize: 20,
    onPageChange: fn(),
    connectorRows: CONNECTOR_ROWS,
  },
} satisfies Meta<typeof TypesTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // Origin pills: built-ins plain, the custom extension accented.
    await expect(canvas.getAllByText("Built-in")).toHaveLength(6);
    await expect(canvas.getByText("Custom")).toBeInTheDocument();
    // The origin column ships its "?" explainer (wave-7 decision).
    await expect(
      canvas.getByRole("button", { name: /Origin — Built-in vs Custom/ }),
    ).toBeInTheDocument();
    // Honest pagination label + facet callback.
    await expect(canvas.getByText("Showing 1–7 of 7")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /Triggers/ }));
    await expect(args.onStratumToggle).toHaveBeenCalledWith("triggers");
  },
};

export const CreateTypeFlow: Story = {
  args: {
    onCreateType: fn(() => Promise.resolve()),
    onExtendType: fn(() => Promise.resolve()),
  },
  play: async ({ args, canvas, userEvent }) => {
    // Any type row carries the "add property" affordance (built-ins included).
    await expect(
      canvas.getAllByRole("button", { name: "+ property" }).length,
    ).toBeGreaterThan(0);
    await userEvent.click(canvas.getByRole("button", { name: "New custom type" }));
    await userEvent.type(canvas.getByLabelText("Type name *"), "Menu item");
    await userEvent.selectOptions(canvas.getByLabelText("Stratum *"), "generics");
    await userEvent.type(canvas.getAllByLabelText("Key")[0], "spice");
    await userEvent.click(canvas.getByRole("button", { name: "Create type" }));
    await expect(args.onCreateType).toHaveBeenCalled();
  },
};

export const ExtendTypeFlow: Story = {
  args: { onExtendType: fn(() => Promise.resolve()) },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getAllByRole("button", { name: "+ property" })[0]);
    await userEvent.type(canvas.getAllByLabelText("Key")[0], "region");
    await userEvent.click(canvas.getByRole("button", { name: "Add properties" }));
    await expect(args.onExtendType).toHaveBeenCalledWith("domain", expect.anything());
  },
};

export const EditTypeFlow: Story = {
  args: { onUpdateType: fn(() => Promise.resolve()) },
  play: async ({ args, canvas, userEvent }) => {
    // Pencil/trash are custom-row-only — the built-ins don't carry them.
    await userEvent.click(canvas.getByRole("button", { name: "Edit type Menu section" }));
    await userEvent.clear(canvas.getByLabelText("Type name *"));
    await userEvent.type(canvas.getByLabelText("Type name *"), "Menu category");
    await userEvent.click(canvas.getByRole("button", { name: "Save changes" }));
    await expect(args.onUpdateType).toHaveBeenCalledWith("menu-kind", expect.anything());
  },
};

export const DeleteTypeFlow: Story = {
  args: {
    onDeleteType: fn(() => Promise.resolve()),
    entitiesOfType: () => [],
    reassignOptions: () => [{ id: "domain", label: "Domain" }],
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Delete type Menu section" }),
    );
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(args.onDeleteType).toHaveBeenCalledWith("menu-kind", {
      entities: "delete",
    });
  },
};

export const Filtered: Story = {
  args: {
    searchValue: "owns",
    strataChips: meta.args.strataChips.map((chip) => ({
      ...chip,
      active: chip.id === "generics",
    })),
    typeRows: [],
    typeTotal: 0,
    connectorRows: CONNECTOR_ROWS.slice(0, 1),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Showing 0 of 0")).toBeInTheDocument();
    await expect(canvas.getAllByText("Nothing matches")).toHaveLength(1);
    await expect(canvas.getByText("Owns")).toBeInTheDocument();
  },
};
