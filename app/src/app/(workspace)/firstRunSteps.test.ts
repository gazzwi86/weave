import { describe, expect, it, vi } from "vitest";

import { firstRunSteps } from "./firstRunSteps";

describe("firstRunSteps", () => {
  it("returns the three ways in, in order", () => {
    const steps = firstRunSteps({ push: vi.fn() });
    expect(steps.map((s) => s.id)).toEqual(["import", "interview", "manual"]);
    expect(steps.map((s) => s.action)).toEqual([
      "Open Import",
      "Open Interviews",
      "Open Explore",
    ]);
  });

  it("import/interview steps push to their routes and need AI", () => {
    const push = vi.fn();
    const steps = firstRunSteps({ push });
    steps[0]?.onAction();
    steps[1]?.onAction();
    expect(push).toHaveBeenNthCalledWith(1, "/import");
    expect(push).toHaveBeenNthCalledWith(2, "/interviews");
    expect(steps[0]?.needsAi).toBe(true);
    expect(steps[1]?.needsAi).toBe(true);
  });

  it("manual step defaults to pushing /explore (Overview's case)", () => {
    const push = vi.fn();
    firstRunSteps({ push })[2]?.onAction();
    expect(push).toHaveBeenCalledWith("/explore");
  });

  it("manual step uses onManualAction when supplied instead of navigating (Explore's own case)", () => {
    const push = vi.fn();
    const onManualAction = vi.fn();
    firstRunSteps({ push, onManualAction })[2]?.onAction();
    expect(onManualAction).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });
});
