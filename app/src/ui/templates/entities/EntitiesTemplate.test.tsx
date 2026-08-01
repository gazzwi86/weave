import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import {
  EntitiesTemplate,
  type EntitiesTemplateProps,
  type EntityRow,
} from "./EntitiesTemplate";

/**
 * Gating coverage for the Entities screen (.SPEC.md §2 RBAC): New/Edit/Delete
 * all cost `stage` and must stay VISIBLE but `aria-disabled` for a role below
 * it, never hidden — the same convention as Types/Import, contrast the
 * Topbar "New" menu's deliberate hide-when-ungranted exception.
 */

const ROW: EntityRow = {
  id: "cmp-square",
  name: "Square POS",
  iri: "bellbird:component/square-pos",
  kindLabel: "Component",
  kindColor: "#38BDF8",
  status: "published",
  steward: "Matty Young",
  updated: "2d ago",
  violations: { violations: 0, warnings: 0 },
};

const DETAIL: EntitiesTemplateProps["inspector"] = {
  state: "ready",
  detail: {
    id: "cmp-square",
    name: "Square POS",
    kindLabel: "Component",
    kindColor: "#38BDF8",
    stratumLabel: "Technology",
    properties: [],
    relations: [],
    terms: [],
    wikiPage: null,
    violations: [],
  },
};

function renderEntities(props: Partial<EntitiesTemplateProps> = {}) {
  return render(
    <ToastProvider>
      <EntitiesTemplate
        searchValue=""
        onSearchChange={vi.fn()}
        chips={[]}
        onChipToggle={vi.fn()}
        rows={[ROW]}
        total={1}
        page={1}
        pageSize={20}
        onPageChange={vi.fn()}
        selectedId="cmp-square"
        onSelectEntity={vi.fn()}
        inspector={DETAIL}
        onViewOnCanvas={vi.fn()}
        onOpenWiki={vi.fn()}
        {...props}
      />
    </ToastProvider>,
  );
}

describe("EntitiesTemplate — gates", () => {
  it("with no gates, New/Edit/Delete are live", () => {
    const onNewEntity = vi.fn();
    renderEntities({
      onNewEntity,
      onEditEntity: vi.fn(),
      onDeleteEntity: vi.fn(() => Promise.resolve()),
    });
    const newButton = screen.getByRole("button", { name: "New entity" });
    expect(newButton.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(newButton);
    expect(onNewEntity).toHaveBeenCalled();
  });

  it("gates.stage disables New entity, visible with a reason — click is a no-op", () => {
    const onNewEntity = vi.fn();
    renderEntities({
      onNewEntity,
      gates: { stage: "A Contributor stages changes — ask an Owner for the role." },
    });
    const newButton = screen.getByRole("button", { name: "New entity" });
    expect(newButton.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(newButton);
    expect(onNewEntity).not.toHaveBeenCalled();
    expect(
      screen.getAllByText("A Contributor stages changes — ask an Owner for the role.")
        .length,
    ).toBeGreaterThan(0);
  });

  it("gates.stage disables the inspector's Edit button", () => {
    const onEditEntity = vi.fn();
    renderEntities({
      onEditEntity,
      gates: { stage: "A Contributor stages changes — ask an Owner for the role." },
    });
    const edit = screen.getByRole("button", { name: "Edit" });
    expect(edit.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(edit);
    expect(onEditEntity).not.toHaveBeenCalled();
  });

  it("gates.stage disables the row pencil/trash, visible not hidden", () => {
    const onEditEntity = vi.fn();
    const onDeleteEntity = vi.fn(() => Promise.resolve());
    renderEntities({
      onEditEntity,
      onDeleteEntity,
      gates: { stage: "A Contributor stages changes — ask an Owner for the role." },
    });
    const rowEdit = screen.getByRole("button", { name: "Edit entity Square POS" });
    const rowDelete = screen.getByRole("button", { name: "Delete entity Square POS" });
    expect(rowEdit.getAttribute("aria-disabled")).toBe("true");
    expect(rowDelete.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(rowEdit);
    fireEvent.click(rowDelete);
    expect(onEditEntity).not.toHaveBeenCalled();
    expect(onDeleteEntity).not.toHaveBeenCalled();
  });
});

describe("EntitiesTemplate — violations column", () => {
  it("renders — for a clean entity", () => {
    renderEntities();
    expect(screen.getByText("—")).toBeDefined();
  });

  it("renders both severities, plural, in the word not just the colour", () => {
    renderEntities({
      rows: [{ ...ROW, violations: { violations: 1, warnings: 2 } }],
    });
    expect(screen.getByText("1 violation")).toBeDefined();
    expect(screen.getByText("2 warnings")).toBeDefined();
  });
});

describe("EntitiesTemplate — inspector violations", () => {
  it("renders the message, path and severity for each fail, before the Edit button", () => {
    renderEntities({
      inspector: {
        state: "ready",
        detail: {
          id: "cmp-square",
          name: "Square POS",
          kindLabel: "Component",
          kindColor: "#38BDF8",
          stratumLabel: "Technology",
          properties: [],
          relations: [],
          terms: [],
          wikiPage: null,
          violations: [
            {
              severity: "violation",
              path: "https://ont.bellbird.coffee/owns",
              message:
                "Every component must have a domain or an actor accountable for it.",
              sourceShape: "ComponentOwnerShape",
            },
          ],
        },
      },
      onEditEntity: vi.fn(),
    });
    expect(
      screen.getByText(
        "Every component must have a domain or an actor accountable for it.",
      ),
    ).toBeDefined();
    expect(screen.getByText("https://ont.bellbird.coffee/owns")).toBeDefined();
    expect(screen.getByText("violation")).toBeDefined();
    expect(screen.getByText("ComponentOwnerShape")).toBeDefined();
  });

  it("shows no Violations section for a clean entity", () => {
    renderEntities();
    // "Violations" is also the column header, so scope to the section heading style.
    expect(
      screen.queryAllByText("Violations").filter((el) => el.tagName === "DIV"),
    ).toHaveLength(0);
  });
});
