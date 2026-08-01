import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GraphNode, KindId, StratumId } from "@/lib/schemas/graph";
import type { WikiPageMeta } from "@/lib/schemas/wiki";

import { CommandPaletteHost } from "./CommandPaletteHost";

/**
 * CommandPaletteHost is the only place a route may reach the palette organism
 * from — this test proves it actually assembles all four item groups (pages,
 * actions, entities, wiki) rather than merely forwarding a prop.
 */

// jsdom does not implement HTMLDialogElement.showModal/close — stub them so
// useModalDialog's effect does not throw (same convention as RejectReasonModal.test.tsx).
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
};
// jsdom does not implement scrollIntoView either — the palette calls it to
// keep the selected row visible while arrowing; a no-op is fine under jsdom.
Element.prototype.scrollIntoView = function scrollIntoView() {};

const NODE: GraphNode = {
  id: "cmp-square",
  iri: "bellbird:component/square-pos",
  kind: "component",
  name: "Square POS",
  x: 0,
  y: 0,
  status: "published",
  updated: "",
  updatedBy: "",
  domain: "Company-wide",
};

const KINDS: Partial<Record<KindId, { label: string; color: string }>> = {
  component: { label: "Component", color: "#000" },
};

const PAGE: WikiPageMeta = {
  id: "domains/kitchen/food-safety",
  title: "Food safety",
  type: "domain-note",
  tags: [],
  entities: [],
  by: "Aroha",
  when: "2026-07-20",
};

const STRATA: Partial<Record<StratumId, { label: string }>> = {
  technology: { label: "Technology" },
};

describe("CommandPaletteHost", () => {
  it("shows the static pages/actions rows immediately, and entity/kind/stratum/wiki rows once searched", () => {
    render(
      <CommandPaletteHost
        open
        nodes={[NODE]}
        kinds={KINDS}
        strata={STRATA}
        wikiPages={[PAGE]}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    // Static groups render with no query typed.
    expect(screen.queryByText("Overview")).not.toBeNull();
    expect(screen.queryByText("New entity")).not.toBeNull();
    // Entities/Types/Strata/Wiki are searchOnly — hidden until the user types.
    expect(screen.queryByText("Square POS — in Explore")).toBeNull();
    expect(screen.queryByText("Component — in Explore")).toBeNull();
    expect(screen.queryByText("Technology — in Explore")).toBeNull();
    expect(screen.queryByText("Food safety")).toBeNull();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Square" } });
    expect(screen.queryByText("Square POS — in Explore")).not.toBeNull();
    expect(screen.queryByText("Square POS — in Entities")).not.toBeNull();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Component" } });
    expect(screen.queryByText("Component — in Explore")).not.toBeNull();
    expect(screen.queryByText("Component — in Types")).not.toBeNull();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Technology" } });
    expect(screen.queryByText("Technology — in Explore")).not.toBeNull();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Food safety" } });
    expect(screen.queryByText("Food safety")).not.toBeNull();
  });

  it("selecting a row calls onSelect with the item id and closes the palette", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPaletteHost
        open
        nodes={[NODE]}
        kinds={KINDS}
        strata={STRATA}
        wikiPages={[PAGE]}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByText("New entity"));
    expect(onSelect).toHaveBeenCalledWith("action:new-entity");
    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    ["Square", "Square POS — in Entities", "entity-page:cmp-square"],
    ["Component", "Component — in Types", "kind-page:component"],
    ["Technology", "Technology — in Explore", "stratum:technology"],
  ])("clicking %s's %s row calls onSelect with %s", (query, rowText, id) => {
    const onSelect = vi.fn();
    render(
      <CommandPaletteHost
        open
        nodes={[NODE]}
        kinds={KINDS}
        strata={STRATA}
        wikiPages={[PAGE]}
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByRole("combobox"), { target: { value: query } });
    fireEvent.click(screen.getByText(rowText));
    expect(onSelect).toHaveBeenCalledWith(id);
  });

  it("typing free text shows an Ask row that routes the question straight through", () => {
    const onSelect = vi.fn();
    render(
      <CommandPaletteHost
        open
        nodes={[NODE]}
        kinds={KINDS}
        strata={STRATA}
        wikiPages={[PAGE]}
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "what does square pos serve?" },
    });
    const askRow = screen.getByText('Ask "what does square pos serve?"');
    expect(askRow).not.toBeNull();

    fireEvent.click(askRow);
    expect(onSelect).toHaveBeenCalledWith("ask:what does square pos serve?");
  });

  it("renders nothing selectable when closed", () => {
    render(
      <CommandPaletteHost
        open={false}
        nodes={[]}
        kinds={{}}
        strata={{}}
        wikiPages={[]}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
