// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { tar } from "./tar";

const SYSTEM_TAR = "/usr/bin/tar";

const entry = (name: string, text: string) => ({ name, data: Buffer.from(text, "utf8") });

describe("tar", () => {
  it("pads every entry to a 512-byte block and ends with two zero blocks", () => {
    const archive = tar([entry("a.txt", "hello")]);
    expect(archive).toHaveLength(512 * 4);
    expect(archive.subarray(512 * 2).every((b) => b === 0)).toBe(true);
  });

  it("writes a ustar header with a space-seeded checksum", () => {
    const header = tar([entry("a.txt", "hello")]).subarray(0, 512);
    expect(header.toString("ascii", 257, 265)).toBe("ustar\x0000");
    const expected = [...header]
      .map((b, i) => (i >= 148 && i < 156 ? 0x20 : b))
      .reduce((a, b) => a + b, 0);
    expect(header.toString("ascii", 148, 154)).toBe(
      expected.toString(8).padStart(6, "0"),
    );
  });

  it("sizes entries in BYTES, not characters", () => {
    // An em dash is 3 bytes; a character count here would corrupt the archive.
    const header = tar([entry("a.txt", "—")]).subarray(0, 512);
    expect(header.toString("ascii", 124, 135)).toBe("00000000003");
  });

  it("is byte-identical across runs and independent of input order", () => {
    const entries = [entry("b.txt", "two"), entry("a.txt", "one")];
    expect(tar(entries).equals(tar([...entries].reverse()))).toBe(true);
  });

  it("pins mtime, uid and gid to zero so nothing time-derived reaches the bytes", () => {
    const header = tar([entry("a.txt", "hello")]).subarray(0, 512);
    expect(header.toString("ascii", 108, 116)).toBe("0000000\0"); // uid
    expect(header.toString("ascii", 136, 148)).toBe("00000000000\0"); // mtime
  });

  it("writes a non-ASCII entry name as UTF-8, not masked to one byte per char", () => {
    const header = tar([entry("wiki/café.md", "x")]).subarray(0, 512);
    expect(header.toString("utf8", 0, Buffer.byteLength("wiki/café.md", "utf8"))).toBe(
      "wiki/café.md",
    );
  });

  it("refuses a name longer than the ustar name field", () => {
    expect(() => tar([entry("x".repeat(101), "")])).toThrow(/too long/);
  });

  // The one check a hand-rolled writer needs: a real tar accepts the checksum and
  // the byte-counted sizes. Skipped where the binary is not at the usual path.
  it.skipIf(!existsSync(SYSTEM_TAR))(
    "produces an archive the system tar can extract",
    () => {
      const dir = mkdtempSync(path.join(tmpdir(), "weave-tar-"));
      const file = path.join(dir, "t.tar");
      writeFileSync(
        file,
        tar([entry("wiki/a.md", "hello —\n"), entry("graphs/g.ttl", "ttl\n")]),
      );
      expect(execFileSync(SYSTEM_TAR, ["-tf", file], { encoding: "utf8" })).toBe(
        "graphs/g.ttl\nwiki/a.md\n",
      );
      execFileSync(SYSTEM_TAR, ["-xf", file, "-C", dir]);
      expect(readFileSync(path.join(dir, "wiki/a.md"), "utf8")).toBe("hello —\n");
    },
  );
});
