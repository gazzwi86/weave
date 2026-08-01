import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { EntitiesTemplate } from "./EntitiesTemplate";
import type { EntityRow, InspectorDetail } from "./EntitiesTemplate";
import { GATE_REASONS } from "../permissions";

// Bellbird rows mirroring graph.json entities (page 1 of 43).
const ROWS: EntityRow[] = [
  {
    id: "cmp-square",
    name: "Square POS",
    iri: "bellbird:component/square-pos",
    kindLabel: "Component",
    kindColor: "#38BDF8",
    status: "published",
    steward: "Matty Young",
    updated: "2d ago",
    violations: { violations: 0, warnings: 0 },
  },
  {
    id: "task-loyalty",
    name: "Accrue loyalty points",
    iri: "bellbird:task/accrue-loyalty-points",
    kindLabel: "Task",
    kindColor: "#F59E0B",
    status: "draft",
    steward: "Shelley Hamer",
    updated: "Today",
    // Mirrors seed/data/governance.json: ProcessOwnerShape (warning) fails task-loyalty.
    violations: { violations: 0, warnings: 1 },
  },
  {
    id: "con-pci",
    name: "PCI-DSS compliance",
    iri: "bellbird:constraint/pci-dss-compliance",
    kindLabel: "Driver",
    kindColor: "#E879F9",
    status: "published",
    steward: "Matty Young",
    updated: "Yesterday",
    violations: { violations: 0, warnings: 0 },
  },
  {
    id: "fact-sales",
    name: "Sales transactions",
    iri: "bellbird:dataset/sales-transactions",
    kindLabel: "Dataset",
    kindColor: "#34D399",
    status: "published",
    steward: "Jordan Barnard",
    updated: "3d ago",
    violations: { violations: 0, warnings: 0 },
  },
];

const DETAIL: InspectorDetail = {
  id: "cmp-square",
  name: "Square POS",
  kindLabel: "Component",
  kindColor: "#38BDF8",
  stratumLabel: "Technology",
  description: "The point-of-sale terminal — takes every order and payment on the floor.",
  properties: [
    { label: "IRI", value: "bellbird:component/square-pos", mono: true },
    { label: "Status", value: "published" },
    { label: "Domain", value: "Front of House" },
    { label: "Updated", value: "2d ago · Matty Young" },
    // Custom-property values render as extra rows after the intrinsic ones.
    { label: "SLA tier", value: "gold" },
  ],
  relations: [
    {
      key: "r1",
      direction: "out",
      connectorLabel: "Serving",
      entityId: "sub-order",
      entityName: "Order handling",
    },
    {
      key: "r2",
      direction: "out",
      connectorLabel: "Manages",
      entityId: "fact-sales",
      entityName: "Sales transactions",
    },
    {
      key: "r3",
      direction: "in",
      connectorLabel: "Influences",
      entityId: "con-pci",
      entityName: "PCI-DSS compliance",
    },
  ],
  terms: [
    {
      term: "Void",
      definition: "Removing a mis-rung item from a sale before payment.",
    },
  ],
  wikiPage: { id: "technology/square-pos", title: "Square POS — why Square" },
  violations: [],
};

// Mirrors seed/data/governance.json: ComponentOwnerShape (violation) fails cmp-deputy —
// used to demo the inspector's Violations section (FIX 3).
const DETAIL_WITH_VIOLATION: InspectorDetail = {
  ...DETAIL,
  id: "cmp-deputy",
  name: "Deputy till",
  violations: [
    {
      severity: "violation",
      path: "https://ont.bellbird.coffee/owns",
      message: "Every component must have a domain or an actor accountable for it.",
      sourceShape: "ComponentOwnerShape",
    },
  ],
};

const meta = {
  title: "Templates/EntitiesTemplate",
  component: EntitiesTemplate,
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
    searchValue: "",
    onSearchChange: fn(),
    chips: [
      { id: "all", label: "All", active: true, dotColor: "var(--color-accent)" },
      {
        id: "s:generics",
        label: "Generics",
        dotColor: "var(--color-stratum-generics)",
        count: 13,
      },
      {
        id: "s:technology",
        label: "Technology",
        dotColor: "var(--color-stratum-technology)",
        count: 12,
      },
    ],
    onChipToggle: fn(),
    rows: ROWS,
    total: 43,
    page: 1,
    pageSize: 20,
    onPageChange: fn(),
    selectedId: null,
    onSelectEntity: fn(),
    inspector: { state: "empty" },
    onViewOnCanvas: fn(),
    onOpenWiki: fn(),
  },
} satisfies Meta<typeof EntitiesTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // Honest pagination straight off the API's X-Total-Count.
    await expect(canvas.getByText("Showing 1–20 of 43")).toBeInTheDocument();
    await expect(canvas.getByText(/Select a row to inspect/)).toBeInTheDocument();
    await userEvent.click(canvas.getByText("Square POS"));
    await expect(args.onSelectEntity).toHaveBeenCalledWith("cmp-square");
    await userEvent.click(canvas.getByRole("button", { name: /Technology/ }));
    await expect(args.onChipToggle).toHaveBeenCalledWith("s:technology");
  },
};

export const WithInspector: Story = {
  args: {
    selectedId: "cmp-square",
    inspector: { state: "ready", detail: DETAIL },
    onNewEntity: fn(),
    onEditEntity: fn(),
  },
  play: async ({ args, canvas, userEvent }) => {
    // Typed relationships + wiki link row render and navigate.
    await expect(canvas.getByText(/→ Serving →/)).toBeInTheDocument();
    // Custom-property value row renders after the intrinsic properties.
    await expect(canvas.getByText("SLA tier")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Order handling" }));
    await expect(args.onSelectEntity).toHaveBeenCalledWith("sub-order");
    await userEvent.click(
      canvas.getByRole("button", { name: /Square POS — why Square/ }),
    );
    await expect(args.onOpenWiki).toHaveBeenCalledWith("technology/square-pos");
    await userEvent.click(canvas.getByRole("button", { name: "View on canvas" }));
    await expect(args.onViewOnCanvas).toHaveBeenCalledWith("cmp-square");
    // New + Edit affordances (aside drawers, wired by the container).
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await expect(args.onEditEntity).toHaveBeenCalledWith("cmp-square");
    await userEvent.click(canvas.getByRole("button", { name: "New entity" }));
    await expect(args.onNewEntity).toHaveBeenCalled();
  },
};

export const WithInspectorViolation: Story = {
  args: {
    selectedId: "cmp-deputy",
    rows: [
      {
        ...ROWS[0],
        id: "cmp-deputy",
        name: "Deputy till",
        violations: { violations: 1, warnings: 0 },
      },
      ...ROWS.slice(1),
    ],
    inspector: { state: "ready", detail: DETAIL_WITH_VIOLATION },
  },
  play: async ({ canvas }) => {
    // Column: word carries the severity, not just colour (docs/standards/design/color.md).
    await expect(canvas.getByText("1 violation")).toBeInTheDocument();
    // Inspector: verbatim message + path + source shape, armed before Edit.
    await expect(
      canvas.getByText(
        "Every component must have a domain or an actor accountable for it.",
      ),
    ).toBeInTheDocument();
    await expect(canvas.getByText("ComponentOwnerShape")).toBeInTheDocument();
  },
};

export const InspectorLoading: Story = {
  args: { selectedId: "cmp-square", inspector: { state: "loading" } },
};

export const InspectorError: Story = {
  args: {
    selectedId: "cmp-square",
    inspector: { state: "error", message: "Entity could not be loaded — try again." },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/could not be loaded/)).toBeInTheDocument();
  },
};

export const EmptyResults: Story = {
  args: { rows: [], total: 0, searchValue: "zzz" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Showing 0 of 0")).toBeInTheDocument();
    await expect(canvas.getByText("Nothing matches")).toBeInTheDocument();
  },
};

export const DeleteEntityFlow: Story = {
  args: {
    onEditEntity: fn(),
    onDeleteEntity: fn(() => Promise.resolve()),
  },
  play: async ({ args, canvas, userEvent }) => {
    // Always-visible row pencil/trash — separate from the inspector's own Edit button.
    await userEvent.click(canvas.getByRole("button", { name: "Edit entity Square POS" }));
    await expect(args.onEditEntity).toHaveBeenCalledWith("cmp-square");
    await userEvent.click(
      canvas.getByRole("button", { name: "Delete entity Square POS" }),
    );
    await expect(canvas.getByText("Delete “Square POS”?")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(args.onDeleteEntity).toHaveBeenCalledWith("cmp-square");
  },
};

export const DeleteEntityError: Story = {
  args: {
    onDeleteEntity: fn(() => Promise.reject(new Error("Could not stage."))),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Delete entity Square POS" }),
    );
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(canvas.getByText("Could not stage.")).toBeInTheDocument();
  },
};

/** A READER: New/Edit/Delete are all `stage` — visible, disabled, named. */
export const GatedForReader: Story = {
  args: {
    selectedId: "cmp-square",
    inspector: { state: "ready", detail: DETAIL },
    gates: { stage: GATE_REASONS.stage },
    onNewEntity: fn(),
    onEditEntity: fn(),
    onDeleteEntity: fn(() => Promise.resolve()),
  },
  play: async ({ args, canvas, userEvent }) => {
    const newButton = canvas.getByRole("button", { name: "New entity" });
    await expect(newButton).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(newButton);
    await expect(args.onNewEntity).not.toHaveBeenCalled();

    const inspectorEdit = canvas.getByRole("button", { name: "Edit" });
    await expect(inspectorEdit).toHaveAttribute("aria-disabled", "true");

    const rowEdit = canvas.getByRole("button", { name: "Edit entity Square POS" });
    await expect(rowEdit).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(rowEdit);
    await expect(args.onEditEntity).not.toHaveBeenCalled();

    const rowDelete = canvas.getByRole("button", { name: "Delete entity Square POS" });
    await expect(rowDelete).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(rowDelete);
    await expect(args.onDeleteEntity).not.toHaveBeenCalled();

    await expect(canvas.getAllByText(GATE_REASONS.stage).length).toBeGreaterThan(0);
  },
};
