import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { TypeFormDrawer } from "./TypeFormDrawer";

const meta = {
  title: "Templates/Types/TypeFormDrawer",
  component: TypeFormDrawer,
  args: {
    open: true,
    mode: "create",
    strata: [
      { id: "generics", label: "Generics" },
      { id: "data", label: "Data" },
    ],
    onClose: fn(),
    onSave: fn(),
  },
} satisfies Meta<typeof TypeFormDrawer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NewCustomType: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(
      canvas.getByRole("heading", { name: "New custom type" }),
    ).toBeInTheDocument();
    await userEvent.type(canvas.getByLabelText("Type name *"), "Menu item");
    // No silent default — the stratum must be explicitly chosen before save.
    await userEvent.selectOptions(canvas.getByLabelText("Stratum *"), "generics");
    // The semiotic palette: pick the solid that signs the type in 3D.
    await userEvent.click(canvas.getByRole("radio", { name: /Cylinder/ }));
    // The repeatable custom-property field group: fill one, add & remove a row.
    await userEvent.type(canvas.getAllByLabelText("Key")[0], "spice");
    await userEvent.type(canvas.getAllByLabelText("Label")[0], "Spice level");
    await userEvent.selectOptions(canvas.getAllByLabelText("Type")[0], "enum");
    await userEvent.click(canvas.getByRole("button", { name: "+ Add property" }));
    const removeButtons = canvas.getAllByRole("button", { name: "Remove" });
    await userEvent.click(removeButtons[removeButtons.length - 1]);
    await userEvent.click(canvas.getByRole("button", { name: "Create type" }));
    await expect(args.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Menu item",
        solid: "cylinder",
        properties: [
          expect.objectContaining({ key: "spice", label: "Spice level", kind: "enum" }),
        ],
      }),
    );
  },
};

export const ExtendBuiltIn: Story = {
  args: { mode: "extend", targetLabel: "Field" },
  play: async ({ args, canvas, userEvent }) => {
    await expect(
      canvas.getByRole("heading", { name: "Add properties — Field" }),
    ).toBeInTheDocument();
    // Extend mode hides the name field — only the property group shows. The
    // solid picker stays hidden too: built-in shapes are read-only.
    await expect(canvas.queryByLabelText("Type name *")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("radio")).not.toBeInTheDocument();
    await userEvent.type(canvas.getAllByLabelText("Key")[0], "region");
    await userEvent.click(canvas.getByRole("button", { name: "Add properties" }));
    await expect(args.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Field",
        properties: [expect.objectContaining({ key: "region" })],
      }),
    );
  },
};
