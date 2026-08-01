import { beforeAll, describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen } from "@testing-library/react";

import { NewTermDrawer, type TermEntityOption } from "./NewTermDrawer";

// jsdom has no <dialog> showModal/close (Drawer's native modal) — the same gap
// every other native-<dialog>-backed component would hit, stubbed once here.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function stub(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function stub(this: HTMLDialogElement) {
    this.open = false;
  };
});

const ENTITY_OPTIONS: TermEntityOption[] = [
  { id: "cmp-square", label: "Square", kindLabel: "System" },
  { id: "cmp-toast", label: "Toast", kindLabel: "System" },
  { id: "prc-recon", label: "End-of-day reconciliation", kindLabel: "Process" },
];

describe("NewTermDrawer — create mode", () => {
  const setup = () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <NewTermDrawer
        open
        term={null}
        existingTerms={["Batch brew"]}
        entityOptions={ENTITY_OPTIONS}
        saving={false}
        onClose={onClose}
        onSave={onSave}
      />,
    );
    return { onSave, onClose };
  };

  it("blocks submit with no name/definition and shows the errors", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Create term" }));
    expect(screen.getByText("Give the term a name.")).not.toBeNull();
    expect(screen.getByText("Give the term a definition.")).not.toBeNull();
  });

  it("blocks a duplicate name against existingTerms", () => {
    const { onSave } = setup();
    fireEvent.change(screen.getByLabelText("Term *"), {
      target: { value: "batch brew" },
    });
    fireEvent.change(screen.getByLabelText("Definition *"), {
      target: { value: "Something." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create term" }));
    expect(screen.getByText("A term with this name already exists.")).not.toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("checking a linked-entity checkbox includes it in the saved entities[]", () => {
    const { onSave } = setup();
    fireEvent.change(screen.getByLabelText("Term *"), {
      target: { value: "Batch brew 2" },
    });
    fireEvent.change(screen.getByLabelText("Definition *"), {
      target: { value: "Filter coffee brewed in bulk." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Square" }));
    fireEvent.click(screen.getByRole("button", { name: "Create term" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ term: "Batch brew 2", entities: ["cmp-square"] }),
    );
  });

  it("filters the linked-entity list as the user types a query", () => {
    setup();
    expect(screen.getByRole("checkbox", { name: "Square" })).not.toBeNull();
    expect(screen.getByRole("checkbox", { name: "Toast" })).not.toBeNull();
    fireEvent.change(screen.getByLabelText("Search entities to link"), {
      target: { value: "recon" },
    });
    expect(screen.queryByRole("checkbox", { name: "Square" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Toast" })).toBeNull();
    expect(
      screen.getByRole("checkbox", { name: "End-of-day reconciliation" }),
    ).not.toBeNull();
  });

  it("shows a no-match message when the query matches nothing", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Search entities to link"), {
      target: { value: "zzzznope" },
    });
    expect(screen.getByText(/No entities match/)).not.toBeNull();
  });

  it("ticking a filtered result adds a chip and keeps it selected after clearing the query", () => {
    const { onSave } = setup();
    fireEvent.change(screen.getByLabelText("Search entities to link"), {
      target: { value: "recon" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "End-of-day reconciliation" }));
    expect(
      screen.getByRole("button", { name: "Remove End-of-day reconciliation" }),
    ).not.toBeNull();
    fireEvent.change(screen.getByLabelText("Search entities to link"), {
      target: { value: "" },
    });
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", {
        name: "End-of-day reconciliation",
      }).checked,
    ).toBe(true);
    fireEvent.change(screen.getByLabelText("Term *"), {
      target: { value: "Batch brew 3" },
    });
    fireEvent.change(screen.getByLabelText("Definition *"), {
      target: { value: "Something." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create term" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ entities: ["prc-recon"] }),
    );
  });

  it("removing a chip unticks its checkbox", () => {
    setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Square" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Square" }));
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: "Square" }).checked,
    ).toBe(false);
    expect(screen.queryByRole("button", { name: "Remove Square" })).toBeNull();
  });

  it("renders the broader/narrower tooltips with accessible wiring", () => {
    setup();
    const broaderHelp = screen.getByRole("button", { name: /Broader term/ });
    expect(broaderHelp.getAttribute("aria-describedby")).not.toBeNull();
    const narrowerHelp = screen.getByRole("button", { name: /Narrower terms/ });
    expect(narrowerHelp.getAttribute("aria-describedby")).not.toBeNull();
  });
});

describe("NewTermDrawer — edit mode", () => {
  const term = {
    term: "Batch brew",
    definition: "Filter coffee brewed in bulk.",
    aka: [],
    broader: "",
    narrower: [],
    related: [],
    entities: ["cmp-square"],
    status: "published" as const,
  };

  it("locks the term name field and pre-checks its existing linked entities", () => {
    const onSave = vi.fn();
    render(
      <NewTermDrawer
        open
        term={term}
        existingTerms={["Batch brew"]}
        entityOptions={ENTITY_OPTIONS}
        saving={false}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );
    expect(screen.getByLabelText("Term *").hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: "Square" }).checked,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: "Toast" }).checked,
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ term: "Batch brew" }));
  });
});
