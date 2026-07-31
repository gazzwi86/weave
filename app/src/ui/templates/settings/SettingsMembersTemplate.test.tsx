import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

// jsdom does not implement HTMLDialogElement.showModal/close — the invite
// Drawer uses a <dialog> under the hood (same stub as CommandPaletteHost.test.tsx).
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
};

import {
  SettingsMembersTemplate,
  type MemberRow,
  type SettingsMembersTemplateProps,
} from "./SettingsMembersTemplate";

/**
 * `canManageMember` coverage (.SPEC.md §2 RBAC, src/lib/auth/access.ts): a
 * Steward may touch a member/grant a role only STRICTLY BELOW their own rank —
 * never a peer Steward, never an Owner, never a grant at or above their own.
 * The base `gates.members` gate (Owner-and-Steward reach the page at all) is
 * covered separately by `GatedForNonOwner`'s story; this file is the second,
 * target-aware layer `actorRole` drives.
 */

const MEMBERS: readonly MemberRow[] = [
  {
    id: "gareth",
    name: "Gareth Williams",
    title: "Owner",
    email: "gareth@bellbird.coffee",
    initials: "GW",
    role: "owner",
    type: "person",
    status: "active",
    lastActive: "now",
    you: true,
  },
  {
    id: "shelley",
    name: "Shelley Tran",
    title: "Steward",
    email: "shelley@bellbird.coffee",
    initials: "ST",
    role: "steward",
    type: "person",
    status: "active",
    lastActive: "now",
  },
  {
    id: "matty",
    name: "Matty Young",
    title: "Contributor",
    email: "matty@bellbird.coffee",
    initials: "MY",
    role: "contributor",
    type: "person",
    status: "active",
    lastActive: "now",
  },
];

function renderMembers(props: Partial<SettingsMembersTemplateProps> = {}) {
  return render(
    <ToastProvider>
      <SettingsMembersTemplate
        members={MEMBERS}
        roleOptions={["owner", "steward", "contributor", "reader"]}
        onRoleChange={vi.fn()}
        onInvite={vi.fn(() => Promise.resolve(undefined))}
        onRevokeInvite={vi.fn()}
        {...props}
      />
    </ToastProvider>,
  );
}

function optionsOf(select: HTMLElement): HTMLOptionElement[] {
  return within(select).getAllByRole<HTMLOptionElement>("option");
}

describe("SettingsMembersTemplate — target-aware member management", () => {
  it("a Steward may grant Matty (a Contributor, below them) any role below their own", () => {
    renderMembers({ actorRole: "steward" });
    const select = screen.getByLabelText("Role of Matty Young");
    for (const option of optionsOf(select)) {
      if (option.value === "owner" || option.value === "steward") {
        expect(option.disabled).toBe(true);
      } else {
        expect(option.disabled).toBe(false);
      }
    }
  });

  it("a Steward may not touch Shelley — a peer Steward, not below their rank", () => {
    renderMembers({ actorRole: "steward" });
    const select = screen.getByLabelText("Role of Shelley Tran");
    for (const option of optionsOf(select)) {
      if (option.value !== "steward") {
        expect(option.disabled).toBe(true);
      }
    }
    expect(select.getAttribute("title")).toBe(
      "This member's role is not below yours — ask an Owner for a role change.",
    );
  });

  it("a Steward may not touch Gareth — an Owner", () => {
    renderMembers({ actorRole: "steward" });
    const select = screen.getByLabelText("Role of Gareth Williams");
    for (const option of optionsOf(select)) {
      if (option.value !== "owner") {
        expect(option.disabled).toBe(true);
      }
    }
  });

  it("onRoleChange is a no-op if a disabled option is forced through", () => {
    const onRoleChange = vi.fn();
    renderMembers({ actorRole: "steward", onRoleChange });
    fireEvent.change(screen.getByLabelText("Role of Shelley Tran"), {
      target: { value: "contributor" },
    });
    expect(onRoleChange).not.toHaveBeenCalled();
  });

  it("an Owner's actorRole leaves every row fully manageable", () => {
    renderMembers({ actorRole: "owner" });
    const select = screen.getByLabelText("Role of Shelley Tran");
    for (const option of optionsOf(select)) {
      expect(option.disabled).toBe(false);
    }
  });

  it("the invite drawer disables owner/steward for a Steward caller, blocking submit", () => {
    const onInvite = vi.fn(() => Promise.resolve(undefined));
    renderMembers({ actorRole: "steward", onInvite });
    fireEvent.click(screen.getByRole("button", { name: /Invite member/ }));
    const roleSelect = screen.getByLabelText("Role");
    const owner = within(roleSelect).getByRole<HTMLOptionElement>("option", {
      name: "owner",
    });
    const steward = within(roleSelect).getByRole<HTMLOptionElement>("option", {
      name: "steward",
    });
    const contributor = within(roleSelect).getByRole<HTMLOptionElement>("option", {
      name: "contributor",
    });
    expect(owner.disabled).toBe(true);
    expect(steward.disabled).toBe(true);
    expect(contributor.disabled).toBe(false);

    // Force the disabled value through (defense in depth) — sendInvite refuses it.
    fireEvent.change(roleSelect, { target: { value: "owner" } });
    const email = screen.getByLabelText("Email *");
    fireEvent.change(email, { target: { value: "new@bellbird.coffee" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invite" }));
    expect(
      screen.getByText(
        "That role is not below yours — ask an Owner to invite at that role.",
      ),
    ).not.toBeNull();
    expect(onInvite).not.toHaveBeenCalled();
  });
});
