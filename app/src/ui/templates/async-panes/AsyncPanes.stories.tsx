import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ErrorPane } from "./ErrorPane";
import { LoadingPane } from "./LoadingPane";

const meta = {
  title: "Templates/AsyncPanes",
  component: ErrorPane,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: 480 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    problem: {
      type: "https://weave.dev/problems/chaos-injected",
      title: "Injected fault",
      status: 500,
      detail: "The chaos middleware injected a server error for this request.",
      chaos: true,
    },
    onRetry: fn(),
  },
} satisfies Meta<typeof ErrorPane>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A chaos-injected 500 — status, detail, type URI and the chaos pill. */
export const ChaosError: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
    await expect(canvas.getByText("chaos")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

/** A validation problem with field-level errors. */
export const ValidationError: Story = {
  args: {
    problem: {
      type: "https://weave.dev/problems/validation",
      title: "Request failed validation",
      status: 400,
      detail: "One or more fields are invalid.",
      errors: [{ path: "filter", message: "Unsupported operator 'gt'" }],
    },
  },
};

/** The in-flight state shown while a container's BFF query resolves. */
export const Loading: Story = {
  render: () => <LoadingPane label="Loading the graph" />,
};
