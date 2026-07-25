import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider, useToast } from "./ToastProvider";

function Fire() {
  const { toast } = useToast();
  return (
    <button type="button" onClick={() => toast("success", "Saved.")}>
      fire
    </button>
  );
}

describe("ToastProvider", () => {
  it("shows a toast, then auto-dismisses after 5.2s + 300ms exit animation", () => {
    vi.useFakeTimers();
    try {
      render(
        <ToastProvider>
          <Fire />
        </ToastProvider>,
      );
      act(() => {
        screen.getByText("fire").click();
      });
      expect(screen.getByText("Saved.")).toBeDefined();

      act(() => {
        vi.advanceTimersByTime(5200);
      });
      // exit-animation window — still mounted, flagged as leaving
      expect(screen.getByText("Saved.")).toBeDefined();

      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.queryByText("Saved.")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("throws when useToast is used outside the provider", () => {
    expect(() => render(<Fire />)).toThrow("inside <ToastProvider>");
  });
});
