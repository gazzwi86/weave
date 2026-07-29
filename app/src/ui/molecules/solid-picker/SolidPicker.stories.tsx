import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { SolidPicker } from "./SolidPicker";

const meta = {
  title: "Molecules/SolidPicker",
  component: SolidPicker,
  args: {
    value: "cube",
    onChange: fn(),
  },
} satisfies Meta<typeof SolidPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // All six solids listed, each with its one-line semiotic meaning.
    await expect(canvas.getAllByRole("radio")).toHaveLength(6);
    await expect(canvas.getByRole("radio", { name: /Cube/ })).toBeChecked();
    await expect(
      canvas.getByText("stores and conduits — capacity holding flow"),
    ).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("radio", { name: /Octahedron/ }));
    await expect(args.onChange).toHaveBeenCalledWith("octa");
  },
};
