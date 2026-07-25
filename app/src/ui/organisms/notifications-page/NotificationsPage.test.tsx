import { describe, expect, it, vi } from "vitest";

import { render, screen, fireEvent } from "@testing-library/react";

import {
  NotificationsPage,
  matchesTab,
  type PageNotification,
} from "./NotificationsPage";

const note = (
  id: string,
  category: string,
  read: boolean,
): PageNotification => ({
  id,
  category,
  read,
  title: `Title ${id}`,
  body: `body ${id}`,
  context: "Somewhere",
  when: "1h ago",
  icon: "bell",
});

const NOTES = [
  note("n1", "approval", false),
  note("n2", "budget", false),
  note("n3", "system", true),
];

const TABS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "budget", label: "Budget" },
];

describe("matchesTab", () => {
  it("handles all / unread / category tabs", () => {
    expect(matchesTab(NOTES[0], "all")).toBe(true);
    expect(matchesTab(NOTES[0], undefined)).toBe(true);
    expect(matchesTab(NOTES[2], "unread")).toBe(false);
    expect(matchesTab(NOTES[1], "unread")).toBe(true);
    expect(matchesTab(NOTES[1], "budget")).toBe(true);
    expect(matchesTab(NOTES[0], "budget")).toBe(false);
  });
});

describe("NotificationsPage", () => {
  const setup = () => {
    const onNavigate = vi.fn();
    const onMarkAllRead = vi.fn();
    render(
      <NotificationsPage
        notifications={NOTES}
        tabs={TABS}
        onNavigate={onNavigate}
        onMarkAllRead={onMarkAllRead}
      />,
    );
    return { onNavigate, onMarkAllRead };
  };

  it("renders all rows on the default tab, unread dot only on unread rows", () => {
    setup();
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByText("Title n1")).toBeTruthy();
    expect(screen.getByText("Title n3")).toBeTruthy();
    // Unread rows carry an sr-only "Unread:" prefix; the read row does not.
    expect(screen.getAllByText("Unread:")).toHaveLength(2);
  });

  it("filters by tab", () => {
    setup();
    fireEvent.click(screen.getByRole("tab", { name: "Unread" }));
    expect(screen.queryByText("Title n3")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Budget" }));
    expect(screen.getByText("Title n2")).toBeTruthy();
    expect(screen.queryByText("Title n1")).toBeNull();
  });

  it("navigates on row click and marks all read", () => {
    const { onNavigate, onMarkAllRead } = setup();
    fireEvent.click(screen.getByText("Title n2"));
    expect(onNavigate).toHaveBeenCalledWith("n2");
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    expect(onMarkAllRead).toHaveBeenCalledOnce();
  });

  it("shows the caught-up empty state when a tab has no rows", () => {
    render(
      <NotificationsPage
        notifications={NOTES.map((n) => ({ ...n, read: true }))}
        tabs={TABS}
        onNavigate={vi.fn()}
        onMarkAllRead={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Unread" }));
    expect(screen.getByText(/all caught up/)).toBeTruthy();
  });
});
