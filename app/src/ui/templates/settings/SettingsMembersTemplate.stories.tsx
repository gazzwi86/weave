import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import membersJson from "@seed/data/members.json";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { SettingsMembersTemplate, type MemberRow } from "./SettingsMembersTemplate";
import { GATE_REASONS } from "../permissions";

const MEMBERS = membersJson as unknown as readonly MemberRow[];

const meta = {
  title: "Templates/Settings/SettingsMembersTemplate",
  component: SettingsMembersTemplate,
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
    members: MEMBERS,
    roleOptions: ["owner", "steward", "contributor", "reader"],
    onRoleChange: fn(),
    onInvite: fn(() => Promise.resolve(undefined)),
    onRevokeInvite: fn(),
  },
} satisfies Meta<typeof SettingsMembersTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Role change PATCHes and toasts with Undo; Undo restores the old role. */
export const RoleChangeWithUndo: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(canvas.getByLabelText("Role of Matty Young"), "reader");
    await expect(args.onRoleChange).toHaveBeenCalledWith("matty", "reader");
    await waitFor(async () => {
      await expect(canvas.getByText("Matty Young is now a reader")).toBeVisible();
    });
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(args.onRoleChange).toHaveBeenCalledWith("matty", "contributor");
    await waitFor(async () => {
      await expect(canvas.getByText("Matty Young is back to contributor.")).toBeVisible();
    });
  },
};

/** Delete goes through the shared ConfirmModal, then toasts with Undo. */
export const DeleteWithConfirm: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Remove Jordan Barnard" }));
    await waitFor(async () => {
      await expect(canvas.getByText("Remove Jordan Barnard?")).toBeVisible();
    });
    await userEvent.click(canvas.getByRole("button", { name: "Remove" }));
    await waitFor(async () => {
      await expect(canvas.getByText("Member removed")).toBeVisible();
    });
    expect(canvas.queryByText("Jordan Barnard")).toBeNull();
    // Undo restores the row.
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(canvas.getByText("Jordan Barnard")).toBeVisible();
  },
};

/**
 * Invite drawer validates the email inline, then calls `onInvite` — the
 * container's real POST /api/v1/members/invite. The pending row itself comes
 * back on the next `["members"]` fetch, not from local state, so this story
 * only asserts the call and the confirmation toast.
 */
export const InviteFlow: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Invite member/ }));
    await waitFor(async () => {
      await expect(canvas.getByText("Invite a member")).toBeVisible();
    });
    // The prefilled address is missing its TLD — the mock's standing example.
    await userEvent.click(canvas.getByRole("button", { name: "Send invite" }));
    await expect(
      canvas.getByText(/That doesn’t look like an email — check for a missing/),
    ).toBeVisible();
    const email = canvas.getByLabelText("Email *");
    await userEvent.clear(email);
    await userEvent.type(email, "rod.sampera@bellbird.coffee");
    await userEvent.click(canvas.getByRole("button", { name: "Send invite" }));
    await expect(args.onInvite).toHaveBeenCalledWith(
      "rod.sampera@bellbird.coffee",
      "contributor",
    );
    await waitFor(async () => {
      await expect(
        canvas.getByText("Invite sent to rod.sampera@bellbird.coffee"),
      ).toBeVisible();
    });
  },
};

/** Chips + search narrow the table. */
export const Filters: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Agents" }));
    await expect(canvas.getByText("Weave agent")).toBeVisible();
    expect(canvas.queryByText("Matty Young")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "All" }));
    await userEvent.type(canvas.getByLabelText("Search members"), "chef");
    await expect(canvas.getByText("Jordan Barnard")).toBeVisible();
    expect(canvas.queryByText("Liam Chapman")).toBeNull();
  },
};

/** Anyone but the OWNER: role selects, invite and remove are visibly off. */
export const GatedForNonOwner: Story = {
  args: { gates: { members: GATE_REASONS.members } },
};

/**
 * Sole-Owner guard (client-side mirror of the BFF's last-owner guard,
 * src/lib/store/members.ts's UPDATE_ROLE_SQL): the seed's only Owner is
 * Gareth ("you"), so every non-owner option in his row is disabled — the
 * select can't be driven to a demotion the server would refuse anyway.
 */
export const SoleOwnerCannotDemoteSelf: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const select = canvas.getByLabelText("Role of Gareth Williams");
    const options = within(select).getAllByRole<HTMLOptionElement>("option");
    for (const option of options) {
      if (option.value === "owner") {
        await expect(option.disabled).toBe(false);
      } else {
        await expect(option.disabled).toBe(true);
      }
    }
    // Any other Owner row (there is none in the seed, so a non-Owner's own
    // select stays fully enabled) is unaffected — spot-check Matty's.
    const otherSelect = canvas.getByLabelText("Role of Matty Young");
    const otherOptions = within(otherSelect).getAllByRole<HTMLOptionElement>("option");
    for (const option of otherOptions) {
      await expect(option.disabled).toBe(false);
    }
  },
};
