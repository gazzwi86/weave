// @vitest-environment node
/**
 * The loader's whole job is failing loudly (a prompt that renders `undefined`
 * into a model call is the worst bug to chase), so most cases here are the
 * failure modes. Real prompt files double as fixtures: every shipped asset must
 * parse, and its declared inputs must render.
 */
import { readdir } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

import { clearPromptCache, loadPrompt, renderPrompt } from "./index";

afterEach(() => {
  vi.unstubAllEnvs();
  clearPromptCache();
});

describe("loadPrompt", () => {
  it("parses every shipped prompt asset", async () => {
    const files = (await readdir("prompts")).filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      if (file === "README.md") continue;
      const name = file.replace(/\.md$/, "");
      const { meta, body } = await loadPrompt(name);
      expect(meta.name).toBe(name);
      expect(body.length).toBeGreaterThan(0);
    }
  });

  it("throws on a prompt that does not exist", async () => {
    await expect(loadPrompt("no.such.prompt")).rejects.toThrow(/no\.such\.prompt/);
  });
});

describe("renderPrompt", () => {
  const FULL = {
    question: "Which systems have no owner?",
    ontology_summary: "(classes)",
    prefixes: "(prefixes)",
  };

  it("substitutes every declared input", async () => {
    const { meta, text } = await renderPrompt("nl2sparql.generate", FULL);
    expect(meta.model).toBe("claude-sonnet-5");
    expect(text).toContain("Which systems have no owner?");
    expect(text).not.toMatch(/\{\{\w+\}\}/);
  });

  it("throws on an input the prompt does not declare", async () => {
    await expect(
      renderPrompt("nl2sparql.generate", { ...FULL, bogus: "x" }),
    ).rejects.toThrow(/no input 'bogus'/);
  });

  it("throws on a missing declared input", async () => {
    await expect(renderPrompt("nl2sparql.generate", { question: "q" })).rejects.toThrow(
      /missing inputs: ontology_summary, prefixes/,
    );
  });

  it("caches in production and re-reads in development", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const first = await loadPrompt("nl2sparql.generate");
    const again = await loadPrompt("nl2sparql.generate");
    expect(again).toBe(first);
    vi.stubEnv("NODE_ENV", "development");
    const dev = await loadPrompt("nl2sparql.generate");
    expect(dev).not.toBe(first);
    expect(dev).toEqual(first);
  });
});
