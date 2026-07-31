import { beforeAll, describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen } from "@testing-library/react";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import type { Term } from "@/lib/schemas/terms";

import { GlossaryTemplate } from "./GlossaryTemplate";

// jsdom has no <dialog> showModal/close — Drawer and ConfirmModal both use it.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function stub(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function stub(this: HTMLDialogElement) {
    this.open = false;
  };
});

const TERM: Term = {
  term: "Batch brew",
  definition: "Filter coffee brewed in bulk.",
  aka: [],
  broader: "",
  narrower: [],
  related: [],
  entities: [],
  status: "published",
};

function renderTemplate(
  overrides: Partial<React.ComponentProps<typeof GlossaryTemplate>> = {},
) {
  const props = {
    terms: [TERM],
    gaps: [],
    entities: {},
    totalEntities: 1,
    onUpdateTerm: vi.fn(() => Promise.resolve()),
    onDeleteTerm: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
  render(
    <ToastProvider>
      <GlossaryTemplate {...props} />
    </ToastProvider>,
  );
  return props;
}

describe("GlossaryTemplate — gaps pill", () => {
  it("hides the gaps pill entirely at zero gaps", () => {
    renderTemplate({ gaps: [] });
    expect(screen.queryByText(/entities have no matching term/)).toBeNull();
  });

  it("shows the gaps pill when there are gaps", () => {
    renderTemplate({ gaps: [{ id: "n1", name: "Square", kind: "system" }] });
    expect(screen.getByText(/1 entities have no matching term/)).not.toBeNull();
  });
});

describe("GlossaryTemplate — edit/delete", () => {
  it("pencil opens the drawer in edit mode with the term name locked", () => {
    renderTemplate();
    fireEvent.click(screen.getByRole("button", { name: "Edit term Batch brew" }));
    expect(screen.getByText("Edit term — Batch brew")).not.toBeNull();
    expect(screen.getByLabelText("Term *").hasAttribute("disabled")).toBe(true);
  });

  it("saving an edit calls onUpdateTerm with the term's name and the form patch", () => {
    const props = renderTemplate();
    fireEvent.click(screen.getByRole("button", { name: "Edit term Batch brew" }));
    fireEvent.change(screen.getByLabelText("Definition *"), {
      target: { value: "Updated definition." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(props.onUpdateTerm).toHaveBeenCalledWith(
      "Batch brew",
      expect.objectContaining({ definition: "Updated definition." }),
    );
  });

  it("trash opens a confirm modal; confirming calls onDeleteTerm", () => {
    const props = renderTemplate();
    fireEvent.click(screen.getByRole("button", { name: "Delete term Batch brew" }));
    expect(screen.getByText("Delete term “Batch brew”?")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(props.onDeleteTerm).toHaveBeenCalledWith("Batch brew");
  });
});
