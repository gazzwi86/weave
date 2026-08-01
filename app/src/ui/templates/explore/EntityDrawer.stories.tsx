import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import type { StratumMeta } from "@ui/organisms/graph-canvas/model";

import { EntityDrawer } from "./EntityDrawer";
import type { ExploreKindMeta } from "./types";

const STRATA: Record<string, StratumMeta> = {
  technology: { label: "Technology", color: "var(--color-stratum-technology)" },
  data: { label: "Data", color: "var(--color-stratum-data)" },
};

const KINDS: Record<string, ExploreKindMeta> = {
  service: {
    label: "Service",
    stratum: "technology",
    color: "#0EA5E9",
    shape: "pill",
    description: "An interface a component exposes.",
    properties: [
      {
        key: "sla",
        label: "SLA tier",
        kind: "enum",
        required: false,
        options: ["bronze", "silver", "gold"],
      },
      { key: "owner", label: "On-call owner", kind: "text", required: false },
      { key: "critical", label: "Business critical", kind: "boolean", required: false },
      { key: "port", label: "Port", kind: "number", required: false },
    ],
  },
  dataset: { label: "Dataset", stratum: "data", color: "#10B981", shape: "circle" },
};

const meta = {
  title: "Templates/Explore/EntityDrawer",
  component: EntityDrawer,
  args: {
    open: true,
    strata: STRATA,
    kinds: KINDS,
    domains: ["Company-wide", "Front of House"],
    onClose: fn(),
    onSave: fn(),
  },
} satisfies Meta<typeof EntityDrawer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CreateWithCustomProperties: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Name *"), "Payments API");
    await userEvent.selectOptions(canvas.getByLabelText("Type *"), "service");
    // The picked type's custom-property inputs appear below Description.
    await userEvent.selectOptions(canvas.getByLabelText("SLA tier"), "gold");
    await userEvent.type(canvas.getByLabelText("On-call owner"), "Ben");
    await userEvent.click(canvas.getByRole("button", { name: "Add to draft" }));
    await expect(args.onSave).toHaveBeenCalledWith({
      name: "Payments API",
      kind: "service",
      domain: "Company-wide",
      description: "",
      values: { sla: "gold", owner: "Ben" },
    });
  },
};

export const EditPrefilled: Story = {
  args: {
    mode: "edit",
    initial: {
      name: "Payments API",
      kind: "service",
      domain: "Front of House",
      description: "",
      values: { sla: "gold" },
    },
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(
      canvas.getByRole("heading", { name: "Edit entity" }),
    ).toBeInTheDocument();
    await expect(canvas.getByLabelText("Name *")).toHaveValue("Payments API");
    await expect(canvas.getByLabelText("SLA tier")).toHaveValue("gold");
    await userEvent.selectOptions(canvas.getByLabelText("SLA tier"), "silver");
    await userEvent.click(canvas.getByRole("button", { name: "Save changes" }));
    await expect(args.onSave).toHaveBeenCalledWith({
      name: "Payments API",
      kind: "service",
      domain: "Front of House",
      description: "",
      values: { sla: "silver" },
    });
  },
};
