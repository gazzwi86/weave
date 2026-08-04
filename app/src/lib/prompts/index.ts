/**
 * The prompt-asset loader. Every AI surface reads its prompt through here, so an
 * edit to a file in `prompts/` changes what the app does — on the next request in
 * development (disk read per call), after a restart in production (cached).
 *
 * Failures are loud by design: a prompt that silently renders `undefined` into a
 * model call is the worst kind of bug to chase (.P5 handoff), so an unknown
 * variable, a missing input, an undeclared placeholder or malformed frontmatter
 * all throw before anything reaches a model.
 *
 * The frontmatter is a fixed flat shape, so this parses it with a few lines
 * rather than a YAML dependency. Ceiling: nested values are unsupported —
 * ponytail: add a real YAML parser only if a prompt ever needs structure.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { assertModelTool } from "../ai/tools";

export const PromptMetaSchema = z.object({
  name: z.string().min(1),
  version: z.number().int().min(1),
  /**
   * Which model TIER the surface needs. The concrete model is resolved at call
   * time from `model_tier.selected` (ai/complete.ts), so an unknown tier must
   * die here rather than route nowhere. `none` marks a prompt that is never
   * sent to a model at all (mcp.tools is read by the CALLER's model).
   */
  tier: z.enum(["high", "fast", "none"]),
  /**
   * The model `pnpm evals` pins its runs to. Evals grade a prompt, so they need
   * one fixed model whatever this workspace's tiers happen to be selecting —
   * the app never reads this field.
   */
  eval_model: z.string().min(1),
  inputs: z.array(z.string()),
  outputs: z.string().min(1),
  eval: z.string().min(1),
  /**
   * The graph tools this prompt's model may call, by registry name. Absent means
   * NONE: tool access is opted into per prompt, never inherited, so adding a
   * prompt cannot quietly widen what a model can reach.
   *
   * Each name is checked against `src/lib/tools/registry.ts` here, at load —
   * a typo or a WRITE tool throws before anything reaches a model, which is the
   * same stance every other field in this frontmatter takes.
   */
  tools: z.array(z.string()).default([]),
});
export type PromptMeta = z.infer<typeof PromptMetaSchema>;

export interface PromptAsset {
  meta: PromptMeta;
  body: string;
}

// process.cwd() is the app root in dev and in the standalone container alike;
// next.config.ts traces prompts/** into the image (same fix as oxigraph's .wasm).
const DIR = path.join(process.cwd(), "prompts");

const cache = new Map<string, PromptAsset>();

/** `---\n…\n---\n` at the top of the file, located without backtracking. */
function splitFrontmatter(raw: string): { header: string; body: string } | null {
  if (!raw.startsWith("---\n")) return null;
  const close = raw.indexOf("\n---\n", 3);
  if (close === -1) return null;
  return { header: raw.slice(4, close), body: raw.slice(close + 5) };
}

function parseValue(raw: string): unknown {
  const hash = raw.indexOf(" #"); // trailing comment, e.g. `model: x  # why`
  const value = (hash === -1 ? raw : raw.slice(0, hash)).trim();
  if (value.startsWith("[")) {
    if (!value.endsWith("]")) throw new Error(`Unterminated list: ${value}`);
    const inner = value.slice(1, -1).trim();
    return inner === "" ? [] : inner.split(",").map((v) => v.trim());
  }
  return /^\d+$/.test(value) ? Number(value) : value;
}

/**
 * One raw asset → validated meta + body. Exported for the loader's own tests,
 * which need the parse without a file behind it.
 */
export function parsePrompt(
  name: string,
  raw: string,
): { meta: PromptMeta; body: string } {
  const split = splitFrontmatter(raw);
  if (split === null) throw new Error(`Prompt '${name}' has no frontmatter block`);
  const entries = split.header
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const at = line.indexOf(":");
      if (at === -1) throw new Error(`Prompt '${name}': bad frontmatter line '${line}'`);
      return [line.slice(0, at).trim(), parseValue(line.slice(at + 1))] as const;
    });
  const meta = PromptMetaSchema.parse(Object.fromEntries(entries));
  if (meta.name !== name) {
    throw new Error(`Prompt file '${name}' declares name '${meta.name}'`);
  }
  // Names, not shapes: zod cannot know the registry, so the tool check is a
  // plain call. It throws the registry's own sentence, which already says
  // whether the name is unknown or merely a write tool.
  for (const toolName of meta.tools) assertModelTool(toolName);
  return { meta, body: split.body.trim() };
}

/** Reads and validates one prompt asset by its file name (without `.md`). */
export async function loadPrompt(name: string): Promise<PromptAsset> {
  const isProd = process.env.NODE_ENV === "production";
  const hit = isProd ? cache.get(name) : undefined;
  if (hit !== undefined) return hit;
  const raw = await readFile(path.join(DIR, `${name}.md`), "utf8");
  const asset = parsePrompt(name, raw);
  if (isProd) cache.set(name, asset);
  return asset;
}

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/**
 * Renders `{{var}}` placeholders. Every supplied var must be a declared input,
 * every declared input must be supplied, and no placeholder may survive — the
 * three ways a prompt drifts from its frontmatter, each fatal here.
 */
export async function renderPrompt(
  name: string,
  vars: Record<string, string>,
): Promise<{ meta: PromptMeta; text: string }> {
  const { meta, body } = await loadPrompt(name);
  const declared = new Set(meta.inputs);
  for (const key of Object.keys(vars)) {
    if (!declared.has(key)) {
      throw new Error(`Prompt '${name}' takes no input '${key}'`);
    }
  }
  const missing = meta.inputs.filter((input) => !(input in vars));
  if (missing.length > 0) {
    throw new Error(`Prompt '${name}' is missing inputs: ${missing.join(", ")}`);
  }
  const text = body.replace(PLACEHOLDER, (whole, key: string) => vars[key] ?? whole);
  const leftover = PLACEHOLDER.exec(text);
  PLACEHOLDER.lastIndex = 0;
  if (leftover !== null) {
    throw new Error(`Prompt '${name}' renders undeclared placeholder '${leftover[0]}'`);
  }
  return { meta, text };
}

/** Test-only: production caching would otherwise leak between cases. */
export function clearPromptCache(): void {
  cache.clear();
}
