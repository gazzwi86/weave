import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Icon, ICON_NAMES } from "./Icon";

const meta = {
  title: "Atoms/Icon",
  component: Icon,
  args: { name: "bell" },
} satisfies Meta<typeof Icon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Every icon in the set, at the mock's common sizes. */
export const AllIcons: Story = {
  render: () => (
    <div className="grid grid-cols-6 gap-3">
      {ICON_NAMES.map((name) => (
        <div
          key={name}
          className="flex flex-col items-center gap-1.5 rounded-md border border-border-soft p-3 text-text-muted"
        >
          <Icon name={name} size={17} />
          <span className="font-mono text-2xs text-text-subtle">{name}</span>
        </div>
      ))}
    </div>
  ),
};
