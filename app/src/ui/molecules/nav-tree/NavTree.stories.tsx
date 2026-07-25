import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { NavTree } from "./NavTree";
import type { NavTreeNode } from "./NavTree";

/* The mock's wiki structure (WIKI page ids → folders), W3: tree goes deeper
   than company/domain/capability/product. Top labels from WK_TOP_LABEL. */
const wikiNodes: NavTreeNode[] = [
  {
    id: "company",
    label: "Company",
    children: [
      { id: "company/culture", label: "The Bellbird way" },
      { id: "company/goals", label: "What we’re aiming at" },
      { id: "company/why-bellbird", label: "Why Bellbird exists" },
    ],
  },
  {
    id: "domains",
    label: "Domains",
    children: [
      {
        id: "domains/front-of-house",
        label: "front-of-house",
        children: [
          { id: "domains/front-of-house/service-standards", label: "Service standards" },
          { id: "domains/front-of-house/till-procedures", label: "Till procedures" },
        ],
      },
      {
        id: "domains/kitchen",
        label: "kitchen",
        children: [
          { id: "domains/kitchen/food-safety", label: "Food safety, day to day" },
          { id: "domains/kitchen/prep-routines", label: "Prep routines" },
        ],
      },
      {
        id: "domains/admin",
        label: "admin",
        children: [
          { id: "domains/admin/payroll-runbook", label: "Payroll runbook" },
          { id: "domains/admin/supplier-management", label: "Supplier management" },
        ],
      },
    ],
  },
  {
    id: "capabilities",
    label: "Capabilities",
    children: [
      {
        id: "capabilities/inventory",
        label: "inventory",
        children: [
          {
            id: "capabilities/inventory/par-levels-rationale",
            label: "Par levels — why they exist",
          },
        ],
      },
    ],
  },
  {
    id: "products",
    label: "Products",
    children: [
      {
        id: "products/loyalty-program",
        label: "loyalty-program",
        children: [
          {
            id: "products/loyalty-program/tiers-design-rationale",
            label: "Loyalty tiers — design rationale",
          },
        ],
      },
    ],
  },
  {
    id: "governance",
    label: "Governance documents",
    children: [
      { id: "governance/brand-guidelines-v3", label: "Brand Guidelines v3" },
      { id: "governance/food-safety-manual-v2", label: "Food Safety Manual v2" },
      { id: "governance/pci-dss-saq-a", label: "PCI-DSS SAQ-A" },
      { id: "governance/enterprise-cloud-standard", label: "Enterprise Cloud Standard" },
      { id: "governance/data-governance-policy-v2", label: "Data Governance Policy v2" },
    ],
  },
];

const meta = {
  title: "Molecules/NavTree",
  component: NavTree,
  args: {
    nodes: wikiNodes,
    label: "Wiki documents",
    activeId: "capabilities/inventory/par-levels-rationale",
    onSelect: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 250 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NavTree>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The wiki tree, all folders open, counts derived from the data. */
export const WikiTree: Story = {};

/** Folders can start collapsed via `defaultCollapsed`. */
export const PartiallyCollapsed: Story = {
  args: { defaultCollapsed: ["domains", "governance", "products"] },
};

/** Draft pages carry a dashed badge pill (mock `.wk-prow.draft`). */
export const WithDraftBadge: Story = {
  args: {
    nodes: [
      {
        id: "drafts",
        label: "Drafts",
        children: [
          { id: "drafts/cold-brew-trial", label: "Cold brew trial", badge: "draft" },
        ],
      },
    ],
    activeId: undefined,
  },
};

/** Interaction: clicking a page reports its id; clicking a folder toggles it. */
export const ClickInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Service standards"));
    await expect(args.onSelect).toHaveBeenCalledWith(
      "domains/front-of-house/service-standards",
    );
    const company = canvas.getByRole("treeitem", { name: /Company/ });
    await userEvent.click(canvas.getByText("Company"));
    await expect(company).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByText("The Bellbird way")).not.toBeInTheDocument();
  },
};

/** WAI-ARIA treeview keyboard support: arrows, Enter, roving focus. */
export const KeyboardInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const company = canvas.getByRole("treeitem", { name: /Company/ });
    company.focus();
    // ArrowDown → first child page
    await userEvent.keyboard("{ArrowDown}");
    await expect(document.activeElement).toHaveTextContent("The Bellbird way");
    // ArrowLeft on a page → back to its parent folder
    await userEvent.keyboard("{ArrowLeft}");
    await expect(document.activeElement).toBe(company);
    // ArrowLeft on an open folder → collapses it
    await userEvent.keyboard("{ArrowLeft}");
    await expect(company).toHaveAttribute("aria-expanded", "false");
    // ArrowRight → expands, second ArrowRight → into first child
    await userEvent.keyboard("{ArrowRight}");
    await expect(company).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{ArrowRight}");
    // Enter on a page → selects it
    await userEvent.keyboard("{Enter}");
    await expect(args.onSelect).toHaveBeenCalledWith("company/culture");
  },
};
