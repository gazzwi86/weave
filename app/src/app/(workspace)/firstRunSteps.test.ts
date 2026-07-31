import { describe, expect, it, vi } from "vitest";

import { firstRunSteps } from "./firstRunSteps";

const base = { gates: {}, keyMissing: false as boolean | undefined };

describe("firstRunSteps", () => {
  it("returns the three ways in, in order", () => {
    const steps = firstRunSteps({ push: vi.fn(), ...base });
    expect(steps.map((s) => s.id)).toEqual(["import", "interview", "manual"]);
    expect(steps.map((s) => s.action)).toEqual([
      "Open Import",
      "Open Interviews",
      "Open Explore",
    ]);
  });

  it("import/interview steps push to their routes", () => {
    const push = vi.fn();
    const steps = firstRunSteps({ push, ...base });
    steps[0]?.onAction();
    steps[1]?.onAction();
    expect(push).toHaveBeenNthCalledWith(1, "/import");
    expect(push).toHaveBeenNthCalledWith(2, "/interviews");
  });

  it("import is never gated; interview is gated when no model key is connected", () => {
    const steps = firstRunSteps({ push: vi.fn(), gates: {}, keyMissing: true });
    expect(steps[0]?.gateReason).toBeUndefined();
    expect(steps[1]?.gateReason).toBe(
      "This needs a model key — connect one in Settings → Models.",
    );
  });

  it("a role gate on interview wins over the missing-key reason", () => {
    const roleReason = "A Contributor runs interviews — ask an Owner for the role.";
    const steps = firstRunSteps({
      push: vi.fn(),
      gates: { interview: roleReason },
      keyMissing: true,
    });
    expect(steps[1]?.gateReason).toBe(roleReason);
  });

  it("manual step defaults to pushing /explore (Overview's case)", () => {
    const push = vi.fn();
    firstRunSteps({ push, ...base })[2]?.onAction();
    expect(push).toHaveBeenCalledWith("/explore");
  });

  it("manual step uses onManualAction when supplied instead of navigating (Explore's own case)", () => {
    const push = vi.fn();
    const onManualAction = vi.fn();
    firstRunSteps({ push, ...base, onManualAction })[2]?.onAction();
    expect(onManualAction).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });
});
