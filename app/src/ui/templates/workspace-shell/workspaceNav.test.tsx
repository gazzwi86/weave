import { describe, expect, it } from "vitest";

import { CONSTITUTION_SIDEBAR, itemIdForPath, sidebarItemLabel } from "./workspaceNav";

describe("itemIdForPath", () => {
  it("resolves exact routes", () => {
    expect(itemIdForPath("/overview")).toBe("overview");
    expect(itemIdForPath("/entities")).toBe("instances");
    expect(itemIdForPath("/activity")).toBe("aud-dashboard");
  });

  it("longest route wins for nested paths", () => {
    expect(itemIdForPath("/settings")).toBe("set-general");
    expect(itemIdForPath("/settings/members")).toBe("set-members");
    expect(itemIdForPath("/activity/history")).toBe("aud-ledger");
  });

  it("prefix must be a whole segment", () => {
    // /settingsfoo must not match /settings.
    expect(itemIdForPath("/settingsfoo")).toBeUndefined();
    expect(itemIdForPath("/nope")).toBeUndefined();
  });
});

describe("sidebarItemLabel", () => {
  it("finds labels across groups, undefined for unknown ids", () => {
    expect(sidebarItemLabel(CONSTITUTION_SIDEBAR, "ce-interviews")).toBe("Interviews");
    expect(sidebarItemLabel(CONSTITUTION_SIDEBAR, "missing")).toBeUndefined();
  });
});
