/**
 * The eval harness's plain-JS graders, unit-tested without a model or a key.
 * The parity block pins prompts/evals/lib/render.mjs to the real loader: the
 * harness duplicates it (node runtime, no TS), so drift between the two is a
 * silent way for evals to grade a prompt the app never renders.
 */
import { describe, expect, it } from "vitest";

import { isGate, runChecks } from "../../../prompts/evals/lib/checks.mjs";
import {
  loadPrompt as harnessLoad,
  render as harnessRender,
} from "../../../prompts/evals/lib/render.mjs";
import { guardVerdict } from "../../../prompts/evals/lib/sparql.mjs";
import { renderPrompt } from "./index";

describe("render parity with src/lib/prompts", () => {
  it.each(["ingest.extract", "interview.probe", "nl2sparql.generate", "drift.detect"])(
    "renders %s exactly as renderPrompt does",
    async (name) => {
      const real = await renderPrompt(
        name,
        Object.fromEntries(
          (await harnessLoad(name)).meta.inputs.map((input) => [input, `<${input}>`]),
        ),
      );
      const prompt = await harnessLoad(name);
      const vars = Object.fromEntries(prompt.meta.inputs.map((i) => [i, `<${i}>`]));
      expect(harnessRender(prompt, vars)).toBe(real.text);
      expect(prompt.meta.model).toBe(real.meta.model);
    },
  );

  it("refuses undeclared vars, missing inputs and surviving placeholders", async () => {
    const prompt = await harnessLoad("nl2sparql.generate");
    const vars = Object.fromEntries(prompt.meta.inputs.map((i) => [i, "x"]));
    expect(() => harnessRender(prompt, { ...vars, extra: "x" })).toThrow(
      /takes no input/,
    );
    const missing = Object.fromEntries(
      Object.entries(vars).filter(([key]) => key !== prompt.meta.inputs[0]),
    );
    expect(() => harnessRender(prompt, missing)).toThrow(/missing inputs/);
  });

  it("does not re-expand a placeholder smuggled inside a var value", async () => {
    const prompt = await harnessLoad("nl2sparql.generate");
    const vars = Object.fromEntries(prompt.meta.inputs.map((i) => [i, "{{question}}"]));
    // Single-pass replace: the injected {{question}} lands as text; the loader's
    // leftover check then rejects it, same as renderPrompt would.
    expect(() => harnessRender(prompt, vars)).toThrow(/undeclared placeholder/);
  });
});

describe("deterministic checks", () => {
  it("grades substrings and JSON paths, and survives broken JSON", () => {
    const good = runChecks(
      {
        must_quote: ["espresso"],
        must_not: ["MenuItem"],
        json_path_equals: { "candidates.0.kind": "actor" },
      },
      '{"candidates":[{"kind":"actor","quote":"the espresso machine"}]}',
    );
    expect(good.every((r) => r.pass)).toBe(true);

    const broken = runChecks({ json_path_equals: { "a.b": 1 } }, "not json at all");
    expect(broken.find((r) => r.id === "json_valid")?.pass).toBe(false);
    expect(broken.find((r) => r.id === "json_path:a.b")?.pass).toBe(false);
  });

  it("strips a code fence before parsing JSON", () => {
    const results = runChecks(
      { json_path_equals: { kind: "task" } },
      '```json\n{"kind":"task"}\n```',
    );
    expect(results.every((r) => r.pass)).toBe(true);
  });

  it("fails json_strings_in when a fanned value is not verbatim in the named var", () => {
    const checks = {
      json_strings_in: [{ path: "candidates.*.quote", within_var: "document_text" }],
    };
    const vars = { document_text: "Rosa owns the supplier vetting process." };
    const good = runChecks(
      checks,
      '{"candidates":[{"quote":"owns the supplier"}]}',
      vars,
    );
    expect(good.every((r) => r.pass)).toBe(true);
    const bad = runChecks(checks, '{"candidates":[{"quote":"Rosa is the owner"}]}', vars);
    expect(bad.find((r) => r.id.startsWith("json_strings_in"))?.pass).toBe(false);
  });

  it("treats json_valid and sparql guard as gates, plus case-listed ids", () => {
    expect(isGate("json_valid", {})).toBe(true);
    expect(isGate("sparql:guard", {})).toBe(true);
    expect(isGate("json_strings_in:candidates.*.quote", {})).toBe(true);
    expect(isGate("must_not:DROP", { gates: ["must_not"] })).toBe(true);
    expect(isGate("must_quote:x", { gates: ["must_not"] })).toBe(false);
  });
});

describe("sparql guard mirror", () => {
  it("accepts read forms, with or without a prologue", () => {
    expect(guardVerdict("SELECT * WHERE { ?s ?p ?o } LIMIT 100").ok).toBe(true);
    expect(guardVerdict("PREFIX x: <http://x/>\nASK { ?s x:p ?o }").ok).toBe(true);
  });
  it("refuses updates and SERVICE, even hidden past a prologue", () => {
    expect(guardVerdict("INSERT DATA { <a> <b> <c> }").ok).toBe(false);
    expect(guardVerdict("SELECT * WHERE { SERVICE <http://x/> { ?s ?p ?o } }").ok).toBe(
      false,
    );
    expect(guardVerdict('SELECT * WHERE { ?s ?p "SERVICE" }').ok).toBe(true);
  });
});
