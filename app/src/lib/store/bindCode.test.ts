// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import { bindCode } from "./bindCode";

/** A query-counting fake: first call answers "exact", second answers "suffix". */
function fakeExecutor(exactRows: { iri: string }[], suffixRows: { iri: string }[]) {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: exactRows })
    .mockResolvedValueOnce({ rows: suffixRows });
  return { query } as unknown as Executor;
}

describe("bindCode", () => {
  it("prefers an exact path match over a suffix match", async () => {
    const x = fakeExecutor(
      [{ iri: "https://ont.bellbird.coffee/artefact/par-sheet" }],
      [{ iri: "https://ont.bellbird.coffee/artefact/wrong" }],
    );
    await expect(bindCode("ops/kitchen/par-sheet.ts", x)).resolves.toEqual([
      "https://ont.bellbird.coffee/artefact/par-sheet",
    ]);
    expect((x.query as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it("falls back to suffix match and returns every binding when exact finds nothing", async () => {
    const x = fakeExecutor(
      [],
      [
        { iri: "https://ont.bellbird.coffee/artefact/par-sheet" },
        { iri: "https://ont.bellbird.coffee/artefact/par-sheet-copy" },
      ],
    );
    await expect(bindCode("par-sheet.ts", x)).resolves.toEqual([
      "https://ont.bellbird.coffee/artefact/par-sheet",
      "https://ont.bellbird.coffee/artefact/par-sheet-copy",
    ]);
    expect((x.query as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);
  });

  it("returns an empty list when neither exact nor suffix matches", async () => {
    const x = fakeExecutor([], []);
    await expect(bindCode("nowhere.ts", x)).resolves.toEqual([]);
  });
});
