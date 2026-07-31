import { describe, expect, it } from "vitest";

import { newActionReasons, NO_KEY_REASON, withKeyGate, type Gates } from "./permissions";

describe("withKeyGate — the connect-key precondition merged into a Gates object", () => {
  it("gates the capability when the key is missing", () => {
    const gates = withKeyGate({}, "ask", true);
    expect(gates.ask).toBe(NO_KEY_REASON);
  });

  it("leaves the capability live when a key is connected", () => {
    const gates = withKeyGate({}, "ask", false);
    expect(gates.ask).toBeUndefined();
  });

  it("stays open while the key state is unknown — no flicker on first paint", () => {
    const gates = withKeyGate({}, "ask", undefined);
    expect(gates.ask).toBeUndefined();
  });

  it("keeps the role reason when both the role and the key block — role wins", () => {
    const roleGates: Gates = { interview: "A Contributor runs interviews." };
    const merged = withKeyGate(roleGates, "interview", true);
    expect(merged.interview).toBe("A Contributor runs interviews.");
  });

  it("does not mutate the input object", () => {
    const roleGates: Gates = {};
    const merged = withKeyGate(roleGates, "ask", true);
    expect(roleGates).toEqual({});
    expect(merged).not.toBe(roleGates);
  });
});

describe("newActionReasons — the global New-menu's capability map, as data", () => {
  it("carries every action live when nothing is gated", () => {
    expect(newActionReasons({})).toEqual({
      proposal: undefined,
      entity: undefined,
      relationship: undefined,
      type: undefined,
      rule: undefined,
      term: undefined,
    });
  });

  it("a Contributor's gates block only the Steward-tier actions (type, rule)", () => {
    const reasons = newActionReasons({ shape: "A Steward edits SHACL shapes." });
    expect(reasons.proposal).toBeUndefined();
    expect(reasons.entity).toBeUndefined();
    expect(reasons.relationship).toBeUndefined();
    expect(reasons.term).toBeUndefined();
    expect(reasons.type).toBe("A Steward edits SHACL shapes.");
    expect(reasons.rule).toBe("A Steward edits SHACL shapes.");
  });

  it("a Reader's gates block every New action", () => {
    const reasons = newActionReasons({
      stage: "stage-reason",
      shape: "shape-reason",
      glossary: "glossary-reason",
    });
    expect(Object.values(reasons).every((r) => r !== undefined)).toBe(true);
  });
});
