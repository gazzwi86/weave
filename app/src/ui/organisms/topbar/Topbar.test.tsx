import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Topbar, type TopbarCounts, type TopbarNewActions } from "./Topbar";

/**
 * `hiddenNewActions` is the one deliberate hide-not-disable exception
 * (.SPEC.md §2 RBAC, see Topbar.tsx's doc comment) — this proves the New
 * menu drops individual entries per role, and disappears entirely once
 * every entry is hidden, rather than opening onto an empty list.
 */

const newActions: TopbarNewActions = {
  onNewProposal: vi.fn(),
  onNewEntity: vi.fn(),
  onNewRelationship: vi.fn(),
  onNewType: vi.fn(),
  onNewRule: vi.fn(),
  onNewTerm: vi.fn(),
};

function renderTopbar(
  hiddenNewActions?: Parameters<typeof Topbar>[0]["hiddenNewActions"],
) {
  return render(
    <Topbar
      breadcrumb={["Constitution", "Overview"]}
      unreadCount={0}
      user={{ name: "Gareth Williams", email: "gareth@bellbird.coffee" }}
      notifications={[]}
      onPaletteOpen={vi.fn()}
      onNotificationNavigate={vi.fn()}
      onViewAllNotifications={vi.fn()}
      onMarkAllRead={vi.fn()}
      onProfile={vi.fn()}
      onSignOut={vi.fn()}
      onViolationsClick={vi.fn()}
      onEntitiesClick={vi.fn()}
      newActions={newActions}
      hiddenNewActions={hiddenNewActions}
    />,
  );
}

const counts: TopbarCounts = { entities: 42, relations: 87, violations: 3 };

describe("Topbar — Entities count button", () => {
  it("renders an Entities button that routes on click, and leaves relations static", () => {
    const onEntitiesClick = vi.fn();
    render(
      <Topbar
        breadcrumb={["Constitution", "Overview"]}
        unreadCount={0}
        user={{ name: "Gareth Williams", email: "gareth@bellbird.coffee" }}
        notifications={[]}
        onPaletteOpen={vi.fn()}
        onNotificationNavigate={vi.fn()}
        onViewAllNotifications={vi.fn()}
        onMarkAllRead={vi.fn()}
        onProfile={vi.fn()}
        onSignOut={vi.fn()}
        counts={counts}
        onViolationsClick={vi.fn()}
        onEntitiesClick={onEntitiesClick}
        newActions={newActions}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "42 entities" }));
    expect(onEntitiesClick).toHaveBeenCalledOnce();
    expect(screen.queryByText("87")?.closest("button")).toBeNull();
  });
});

describe("Topbar — New menu gating", () => {
  it("with no hiddenNewActions, all six entries show", async () => {
    renderTopbar();
    await screen.findByRole("button", { name: "New" });
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    for (const label of [
      "New proposal",
      "New entity",
      "New relationship",
      "New type",
      "New rule",
      "New term",
    ]) {
      expect(screen.getByRole("button", { name: label })).not.toBeNull();
    }
  });

  it("a Contributor (stage-only) sees proposal/entity/relationship, not type/rule/term", () => {
    renderTopbar({ onNewType: true, onNewRule: true, onNewTerm: true });
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(screen.getByRole("button", { name: "New proposal" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "New entity" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "New relationship" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "New type" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New rule" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New term" })).toBeNull();
  });

  it("a Reader (all six hidden) sees no New button at all", () => {
    renderTopbar({
      onNewProposal: true,
      onNewEntity: true,
      onNewRelationship: true,
      onNewType: true,
      onNewRule: true,
      onNewTerm: true,
    });
    expect(screen.queryByRole("button", { name: "New" })).toBeNull();
  });
});
