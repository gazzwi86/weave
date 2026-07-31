import { describe, expect, it } from "vitest";

import { NO_KEY_REASON, withKeyGate, type Gates } from "./permissions";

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
