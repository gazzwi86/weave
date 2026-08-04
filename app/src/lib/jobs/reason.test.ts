// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { ModelUnavailableError, NoModelKeyError } from "../ai/complete";

import { runFailureReason } from "./reason";

describe("runFailureReason", () => {
  it("passes an AI config error's message through verbatim", () => {
    const e = new ModelUnavailableError(
      "Ollama did not answer for 'qwen3.5' within 120000ms (waited 120.0s).",
    );
    expect(runFailureReason(e)).toBe(e.message);
  });

  it("passes NoModelKeyError's message through", () => {
    expect(runFailureReason(new NoModelKeyError())).toBe(
      "No model key is connected — AI surfaces are paused (connect a key).",
    );
  });

  it("replaces an unexpected error's message with a generic one and logs it", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const boom = new Error('relation "insight_run" does not exist at /app/src/lib/db');
    expect(runFailureReason(boom)).toBe(
      "The run failed unexpectedly. Check the server logs.",
    );
    expect(spy).toHaveBeenCalledWith("job failed", boom);
    spy.mockRestore();
  });

  it("handles a thrown non-Error the same way", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(runFailureReason("boom")).toBe(
      "The run failed unexpectedly. Check the server logs.",
    );
    spy.mockRestore();
  });
});
