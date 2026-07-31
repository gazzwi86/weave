import { describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen } from "@testing-library/react";

import { RejectReasonModal } from "./RejectReasonModal";

// jsdom does not implement HTMLDialogElement.showModal/close — stub them so
// useModalDialog's effect does not throw.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
};

describe("RejectReasonModal", () => {
  it("refuses an empty reason — same rule window.prompt enforced", () => {
    const onConfirm = vi.fn();
    render(
      <RejectReasonModal
        open
        subject="Oat milk supplier — new supplier portal"
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText(/reason is required/)).toBeTruthy();
  });

  it("confirms a trimmed, non-empty reason and reaches a screen-reader-reachable field", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <RejectReasonModal
        open
        subject="Oat milk supplier — new supplier portal"
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );
    const field = screen.getByLabelText("Reason *");
    fireEvent.change(field, {
      target: { value: "  Duplicate of an existing supplier  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onConfirm).toHaveBeenCalledWith("Duplicate of an existing supplier");
    expect(onClose).toHaveBeenCalled();
  });

  it("Cancel closes without confirming", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <RejectReasonModal open subject="X" onConfirm={onConfirm} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("Escape closes the dialog without confirming", () => {
    const onClose = vi.fn();
    render(<RejectReasonModal open subject="X" onConfirm={vi.fn()} onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("clicking the backdrop (the dialog element itself) closes it", () => {
    const onClose = vi.fn();
    render(<RejectReasonModal open subject="X" onConfirm={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalled();
  });

  it("clicking inside the modal content does not close it", () => {
    const onClose = vi.fn();
    render(<RejectReasonModal open subject="X" onConfirm={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("heading"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("typing a non-blank reason clears a prior validation error", () => {
    render(<RejectReasonModal open subject="X" onConfirm={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(screen.getByText(/reason is required/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reason *"), { target: { value: "Because" } });
    expect(screen.queryByText(/reason is required/)).toBeNull();
  });
});
