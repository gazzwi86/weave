import { describe, expect, it } from "vitest";

import { ActivityTypeSchema } from "@/lib/schemas/activity";

import { TYPE_OPTIONS } from "./page";

/**
 * The type filter dropdown must never drift from the activity types the store
 * actually records. TYPE_OPTIONS is derived from ActivityTypeSchema (the
 * store/API's shared compile-time source), so this locks that relationship in
 * as a runtime check too.
 */
describe("activity history TYPE_OPTIONS", () => {
  it("covers exactly the recorded activity types, plus 'all'", () => {
    const values = TYPE_OPTIONS.map((o) => o.value).sort((a, b) => a.localeCompare(b));
    const expected = ["all", ...ActivityTypeSchema.options].sort((a, b) =>
      a.localeCompare(b),
    );
    expect(values).toEqual(expected);
  });

  it("has a label for every option", () => {
    for (const option of TYPE_OPTIONS) {
      expect(option.label).toBeTruthy();
    }
  });
});
