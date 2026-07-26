import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ConnectKeyNotice } from "./ConnectKeyNotice";

const meta = {
  title: "Molecules/ConnectKeyNotice",
  component: ConnectKeyNotice,
  args: {
    surface: "extract model changes from documents",
    onConnectKey: fn(),
  },
} satisfies Meta<typeof ConnectKeyNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

/** §7's degraded state: the AI half paused, the rest of the product intact. */
export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Connect a key" }));
    await expect(args.onConnectKey).toHaveBeenCalled();
  },
};

/** No route to send them to (e.g. a member without settings access). */
export const WithoutAction: Story = {
  args: { surface: "turn plain-language questions into SPARQL", onConnectKey: undefined },
};
