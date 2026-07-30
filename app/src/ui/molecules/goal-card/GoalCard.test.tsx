import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DriverCard } from "./DriverCard";
import type { DriverCardProps } from "./DriverCard";
import { GoalCard } from "./GoalCard";

describe("GoalCard", () => {
  const setup = () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <GoalCard
        name="5,000 loyalty members by Q4"
        measure="active members in the loyalty ledger ≥ 5,000"
        links={[{ name: "Loyalty platform", color: "var(--color-stratum-technology)" }]}
        onEdit={onEdit}
        onDelete={onDelete}
      />,
    );
    return { onEdit, onDelete };
  };

  it("renders name, measure and link chips", () => {
    setup();
    expect(screen.getByText("5,000 loyalty members by Q4")).not.toBeNull();
    expect(screen.getByText(/active members in the loyalty ledger/)).not.toBeNull();
    expect(screen.getByText("Loyalty platform")).not.toBeNull();
  });

  it("edit and delete are always-visible buttons that fire", () => {
    const { onEdit, onDelete } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Edit goal/ }));
    fireEvent.click(screen.getByRole("button", { name: /Delete goal/ }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("omits measure and chip row when empty", () => {
    render(
      <GoalCard
        name="Open the second site"
        links={[]}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText("Open the second site")).not.toBeNull();
    expect(screen.queryByText(/≥/)).toBeNull();
  });
});

describe("DriverCard", () => {
  const setup = (props: Partial<DriverCardProps> = {}) => {
    const handlers = { onView: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
    render(
      <DriverCard
        name="PCI-DSS compliance"
        kind="Constraint"
        description="Card data never touches our own servers."
        linkGroups={[
          {
            connector: "dictates",
            entities: [{ name: "Square POS", color: "var(--color-stratum-technology)" }],
          },
          {
            connector: "realized by",
            entities: [
              { name: "Accrue loyalty points", color: "var(--color-stratum-triggers)" },
            ],
          },
        ]}
        iri="bellbird:constraint/pci-dss-compliance"
        steward="Matty Young"
        {...handlers}
        {...props}
      />,
    );
    return handlers;
  };

  it("renders name, kind pill, description and typed link groups", () => {
    setup();
    expect(screen.getByText("PCI-DSS compliance")).not.toBeNull();
    expect(screen.getByText("Constraint")).not.toBeNull();
    expect(screen.getByText("dictates")).not.toBeNull();
    expect(screen.getByText("realized by")).not.toBeNull();
    expect(screen.getByText("Square POS")).not.toBeNull();
    expect(
      screen.getByText("bellbird:constraint/pci-dss-compliance · steward Matty Young"),
    ).not.toBeNull();
  });

  it("fires view/edit/delete", () => {
    const { onView, onEdit, onDelete } = setup();
    fireEvent.click(screen.getByRole("button", { name: "View on canvas" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit PCI-DSS compliance" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete PCI-DSS compliance" }));
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("renders the footer from iri alone and hides View without a handler", () => {
    setup({ steward: undefined, onView: undefined });
    expect(screen.getByText("bellbird:constraint/pci-dss-compliance")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "View on canvas" })).toBeNull();
  });
});
