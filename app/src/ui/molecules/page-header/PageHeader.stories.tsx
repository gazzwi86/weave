import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Button } from "@ui/atoms/Button";
import { Tooltip } from "@ui/atoms/Tooltip";

import { PageHeader } from "./PageHeader";

const meta = {
  title: "Molecules/PageHeader",
  component: PageHeader,
  args: {
    eyebrow: "Constitution",
    title: "Types",
  },
} satisfies Meta<typeof PageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The mock's Types header: eyebrow, "?" tip, sub, trailing ghost action. */
export const Full: Story = {
  args: {
    tooltip: (
      <Tooltip title="Types">
        The shapes an entity can take — framework types are read-only, extension
        types are yours to shape.
      </Tooltip>
    ),
    sub: "31 framework types across four strata, plus 9 connector types. Framework types are read-only; extensions are yours to shape.",
    actions: <Button variant="ghost">New extension kind</Button>,
  },
};

/** Title + sub only (the Ask screen). */
export const Minimal: Story = {
  args: {
    title: "Ask",
    sub: "Ask in plain language — Weave generates SPARQL you can edit.",
  },
};
