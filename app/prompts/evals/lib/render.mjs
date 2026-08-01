/**
 * Prompt loading for the eval harness. Mirrors src/lib/prompts/index.ts
 * (frontmatter contract, single-pass substitution, the three drift checks) in
 * plain JS because the harness runs under `node`, not the TS toolchain. The
 * single-pass replace matters: a `{{x}}` smuggled inside a var value must land
 * as text, never re-expand. Parity with the real loader is pinned by
 * src/lib/prompts/evals-render-parity.test.ts.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const promptsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const parseValue = (raw) => {
  const hash = raw.indexOf(" #");
  const value = (hash === -1 ? raw : raw.slice(0, hash)).trim();
  if (value.startsWith("[")) {
    if (!value.endsWith("]")) throw new Error(`Unterminated list: ${value}`);
    const inner = value.slice(1, -1).trim();
    return inner === "" ? [] : inner.split(",").map((v) => v.trim());
  }
  return /^\d+$/.test(value) ? Number(value) : value;
};

/** Parse `name.md` frontmatter + body. Throws on a malformed asset. */
export async function loadPrompt(name) {
  const raw = await readFile(path.join(promptsDir, `${name}.md`), "utf8");
  if (!raw.startsWith("---\n"))
    throw new Error(`Prompt '${name}' has no frontmatter block`);
  const close = raw.indexOf("\n---\n", 3);
  if (close === -1) throw new Error(`Prompt '${name}' has no frontmatter block`);
  const meta = {};
  for (const line of raw.slice(4, close).split("\n")) {
    if (line.trim() === "") continue;
    const at = line.indexOf(":");
    if (at === -1) throw new Error(`Prompt '${name}': bad frontmatter line '${line}'`);
    meta[line.slice(0, at).trim()] = parseValue(line.slice(at + 1));
  }
  for (const key of ["name", "eval_model", "inputs"]) {
    if (meta[key] === undefined)
      throw new Error(`Prompt '${name}' frontmatter lacks ${key}`);
  }
  return { meta, body: raw.slice(close + 5).trim() };
}

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/** Substitute {{vars}} with the loader's three drift checks, single pass. */
export function render(prompt, vars) {
  const { meta, body } = prompt;
  const declared = new Set(meta.inputs);
  for (const key of Object.keys(vars)) {
    if (!declared.has(key))
      throw new Error(`Prompt '${meta.name}' takes no input '${key}'`);
  }
  const missing = meta.inputs.filter((input) => !(input in vars));
  if (missing.length > 0) {
    throw new Error(`Prompt '${meta.name}' is missing inputs: ${missing.join(", ")}`);
  }
  const text = body.replace(PLACEHOLDER, (whole, key) => vars[key] ?? whole);
  const leftover = PLACEHOLDER.exec(text);
  PLACEHOLDER.lastIndex = 0;
  if (leftover !== null) {
    throw new Error(
      `Prompt '${meta.name}' renders undeclared placeholder '${leftover[0]}'`,
    );
  }
  return text;
}
