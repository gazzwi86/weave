import { describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen } from "@testing-library/react";

import { InspectorPanel } from "./InspectorPanel";
import type { ExploreKindMeta, ExploreNode } from "./types";

const KIND: ExploreKindMeta = {
  label: "System",
  stratum: "physical",
  color: "#84CC16",
  shape: "tag",
  description: "A system.",
  properties: [],
};

const NODE: ExploreNode = {
  id: "cmp-square",
  kind: "system",
  name: "Square",
  x: 0,
  y: 0,
  iri: "bellbird:system/square",
  status: "published",
  updated: "Yesterday",
  updatedBy: "Matty Young",
  domain: "Front of House",
  values: {},
};

const BASE_PROPS = {
  node: NODE,
  kind: KIND,
  stratumLabel: "Physical",
  relations: [],
  linkTypes: [],
  onSearchAround: vi.fn(),
  onClearSearchAround: vi.fn(),
  onClose: vi.fn(),
  onSelectOther: vi.fn(),
  onAddRelationship: vi.fn(),
  onDraftTerm: vi.fn(),
};

describe("InspectorPanel — link existing term", () => {
  it("with a termTip, shows neither the draft button nor the picker", () => {
    render(<InspectorPanel {...BASE_PROPS} termTip="Defined as: Square" />);
    expect(screen.queryByText("No term yet — draft one with AI")).toBeNull();
    expect(screen.queryByText("…or link an existing term")).toBeNull();
  });

  it("with no termTip and no existing terms, offers only the draft button", () => {
    render(<InspectorPanel {...BASE_PROPS} existingTermNames={[]} />);
    expect(screen.getByText("No term yet — draft one with AI")).not.toBeNull();
    expect(screen.queryByText("…or link an existing term")).toBeNull();
  });

  it("with no termTip and existing terms, offers the picker and calls onLinkTerm", () => {
    const onLinkTerm = vi.fn();
    render(
      <InspectorPanel
        {...BASE_PROPS}
        existingTermNames={["Batch brew", "Docket"]}
        onLinkTerm={onLinkTerm}
      />,
    );
    fireEvent.click(screen.getByText("…or link an existing term"));
    fireEvent.click(screen.getByRole("button", { name: "Docket" }));
    expect(onLinkTerm).toHaveBeenCalledWith("Docket");
  });
});

describe("InspectorPanel — gates", () => {
  it("with no addRelationshipGate, + Add relationship is live", () => {
    const onAddRelationship = vi.fn();
    render(<InspectorPanel {...BASE_PROPS} onAddRelationship={onAddRelationship} />);
    const button = screen.getByRole("button", { name: "+ Add relationship" });
    expect(button.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(button);
    expect(onAddRelationship).toHaveBeenCalled();
  });

  it("addRelationshipGate disables + Add relationship, visible with a reason", () => {
    const onAddRelationship = vi.fn();
    render(
      <InspectorPanel
        {...BASE_PROPS}
        onAddRelationship={onAddRelationship}
        addRelationshipGate="A Contributor stages changes — ask an Owner for the role."
      />,
    );
    const button = screen.getByRole("button", { name: "+ Add relationship" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(onAddRelationship).not.toHaveBeenCalled();
    expect(
      screen.getByText("A Contributor stages changes — ask an Owner for the role."),
    ).not.toBeNull();
  });
});
