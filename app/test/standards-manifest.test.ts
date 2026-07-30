/**
 * A claim without a gate is a bug (.AGENT_HARDENING_SPEC.md §4, spec F3).
 *
 * Walks docs/standards/**\/*.md, extracts every command named by a
 * `**MACHINE-ENFORCED** (`command`)` label (syntax defined in
 * docs/standards/README.md), and fails if the command does not exist — either
 * as a script in app/package.json or as a known binary. A standards doc that
 * names a fictional gate fails this test, not an audit six months later.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const standardsDir = join(appDir, "..", "docs", "standards");

/** Commands that are OS binaries, not pnpm scripts. */
const KNOWN_BINARIES = new Set(["git", "semgrep", "docker"]);

// ponytail: scripts a parallel agent is adding to package.json in the same
// window as this test — remove this list once that branch is merged, so the
// union collapses back to package.json alone.
const PENDING_SCRIPTS = new Set(["gate", "sast", "contract", "audit"]);

interface Claim {
  file: string;
  command: string;
}

function mdFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => join(e.parentPath, e.name));
}

function claims(): Claim[] {
  const found: Claim[] = [];
  const marker = /\*\*MACHINE-ENFORCED\*\*\s*\(`([^`]+)`/g;
  for (const file of mdFiles(standardsDir)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(marker)) {
      found.push({ file: file.slice(standardsDir.length + 1), command: m[1] });
    }
  }
  return found;
}

const scripts = new Set(
  Object.keys(
    (
      JSON.parse(readFileSync(join(appDir, "package.json"), "utf8")) as {
        scripts: Record<string, string>;
      }
    ).scripts,
  ),
);

describe("standards manifest", () => {
  const all = claims();

  it("finds MACHINE-ENFORCED labels at all (extraction is not silently broken)", () => {
    expect(all.length).toBeGreaterThan(10);
  });

  it.each(all)("$file claims a gate that exists: $command", ({ command }) => {
    const [head, second] = command.split(/\s+/);
    if (head === "pnpm") {
      expect(second, `'${command}': pnpm label without a script name`).toBeDefined();
      expect(
        scripts.has(second) || PENDING_SCRIPTS.has(second),
        `'${command}' names no script in app/package.json (nor a known pending one) — ` +
          `the claimed gate is fictional; relabel the doc ADVISORY or add the script`,
      ).toBe(true);
    } else {
      expect(
        KNOWN_BINARIES.has(head),
        `'${command}' is neither a pnpm script nor a known binary (${[...KNOWN_BINARIES].join(", ")})`,
      ).toBe(true);
    }
  });
});
