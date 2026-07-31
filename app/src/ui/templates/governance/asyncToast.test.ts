import { describe, expect, it, vi } from "vitest";

import { commitAndToast, confirmAndToast } from "./asyncToast";

describe("commitAndToast", () => {
  it("runs onSuccess and toasts success when the action resolves", async () => {
    const onSuccess = vi.fn();
    const toast = vi.fn();
    await commitAndToast(() => Promise.resolve(), onSuccess, toast, "done");
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(toast).toHaveBeenCalledWith("success", "done");
  });

  it("toasts the Error message and skips onSuccess when the action rejects", async () => {
    const onSuccess = vi.fn();
    const toast = vi.fn();
    await commitAndToast(
      () => Promise.reject(new Error("nope")),
      onSuccess,
      toast,
      "done",
    );
    expect(onSuccess).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("error", "nope");
  });
});

describe("confirmAndToast", () => {
  it("toasts info and runs cleanup when the action resolves", async () => {
    const cleanup = vi.fn();
    const toast = vi.fn();
    await confirmAndToast(() => Promise.resolve(), cleanup, toast, "gone");
    expect(toast).toHaveBeenCalledWith("info", "gone");
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("toasts the error but still runs cleanup when the action rejects", async () => {
    const cleanup = vi.fn();
    const toast = vi.fn();
    await confirmAndToast(
      () => Promise.reject(new Error("boom")),
      cleanup,
      toast,
      "gone",
    );
    expect(toast).toHaveBeenCalledWith("error", "boom");
    expect(cleanup).toHaveBeenCalledOnce();
  });
});
