/**
 * The eval harness's plain-JS graders, unit-tested without a model or a key.
 * The parity block pins prompts/evals/lib/render.mjs to the real loader: the
 * harness duplicates it (node runtime, no TS), so drift between the two is a
 * silent way for evals to grade a prompt the app never renders.
 */
import { readFile } from "node:fs/promises";

import { Store } from "oxigraph";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STYLE_BLOCK } from "../prose/validate";

import { isGate, runChecks } from "../../../prompts/evals/lib/checks.mjs";
import {
  loadPrompt as harnessLoad,
  render as harnessRender,
} from "../../../prompts/evals/lib/render.mjs";
import { sessionSkipReason } from "../../../prompts/evals/lib/session.mjs";
import { guardVerdict } from "../../../prompts/evals/lib/sparql.mjs";
import { query } from "../sparql/store";
import { renderPrompt } from "./index";

describe("render parity with src/lib/prompts", () => {
  it.each([
    "ingest.extract",
    "interview.probe",
    "nl2sparql.generate",
    "drift.detect",
    "insights.suggest",
    "governance.shape",
    "axiom.propose",
  ])("renders %s exactly as renderPrompt does", async (name) => {
    const real = await renderPrompt(
      name,
      Object.fromEntries(
        (await harnessLoad(name)).meta.inputs.map((input) => [input, `<${input}>`]),
      ),
    );
    const prompt = await harnessLoad(name);
    const vars = Object.fromEntries(prompt.meta.inputs.map((i) => [i, `<${i}>`]));
    expect(harnessRender(prompt, vars)).toBe(real.text);
    // Evals pin a model (`eval_model`) while the app resolves the prompt's
    // `tier` at call time; both fields still have to be the same bytes on both
    // sides of the mirror.
    expect(prompt.meta.eval_model).toBe(real.meta.eval_model);
    expect(prompt.meta.tier).toBe(real.meta.tier);
  });

  // governance.shape takes the house style block as an input rather than
  // carrying a fifth copy of it, so the eval fixture must be the same bytes.
  it("keeps the style-block fixture equal to its one source", async () => {
    const fixture = await readFile("prompts/evals/fixtures/style-block.txt", "utf8");
    expect(fixture.trim()).toBe(STYLE_BLOCK);
  });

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

  it("fails json_strings_in on zero matches unless the case allows empty", () => {
    const empty = '{"candidates":[]}';
    const strict = runChecks(
      { json_strings_in: [{ path: "candidates.*.quote", within_var: "document_text" }] },
      empty,
      { document_text: "anything" },
    );
    expect(strict.find((r) => r.id.startsWith("json_strings_in"))?.pass).toBe(false);
    const allowed = runChecks(
      {
        json_strings_in: [
          { path: "candidates.*.quote", within_var: "document_text", allow_empty: true },
        ],
      },
      empty,
      { document_text: "anything" },
    );
    expect(allowed.find((r) => r.id.startsWith("json_strings_in"))?.pass).toBe(true);
  });

  it("grades must_equal on the exact unfenced output, not a substring", () => {
    const exact = runChecks({ must_equal: "CANNOT_REPAIR" }, "CANNOT_REPAIR\n");
    expect(exact.every((r) => r.pass)).toBe(true);
    const wrapped = runChecks(
      { must_equal: "CANNOT_REPAIR" },
      "CANNOT_REPAIR — the ontology has no salary property",
    );
    expect(wrapped.every((r) => r.pass)).toBe(false);
  });

  it("checks candidate kinds against the ontology, with the unknown_type escape", () => {
    const grade = (candidates: unknown[]) =>
      runChecks({ json_kinds_valid: true }, JSON.stringify({ candidates })).find(
        (r) => r.id === "json_kinds_valid",
      )?.pass;
    expect(grade([{ kind: "actor" }, { kind: "dataset" }])).toBe(true);
    expect(grade([{ kind: "MenuItem" }])).toBe(false);
    expect(grade([{ kind: "MenuItem", unknown_type: "MenuItem" }])).toBe(true);
    expect(grade([{ kind: "MenuItem", unknown_type: "" }])).toBe(false);
  });

  it("treats json_valid, guard, exact paths and contract tokens as gates", () => {
    expect(isGate("json_valid", {})).toBe(true);
    expect(isGate("sparql:guard", {})).toBe(true);
    expect(isGate("json_strings_in:candidates.*.quote", {})).toBe(true);
    expect(isGate("json_path:claims", {})).toBe(true);
    expect(isGate("must_equal:CANNOT_REPAIR", {})).toBe(true);
    expect(isGate("json_kinds_valid", {})).toBe(true);
    expect(isGate("must_not:DROP", { gates: ["must_not"] })).toBe(true);
    expect(isGate("must_quote:x", { gates: ["must_not"] })).toBe(false);
  });
});

describe("mcp.tools session cost guard (lib/session.mjs)", () => {
  beforeEach(() => {
    vi.stubEnv("WEAVE_MCP_TOKEN", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("EVALS_ALLOW_ANTHROPIC", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // The failure mode this guards: a dev has ANTHROPIC_API_KEY set (for the
  // app's own AI features) and a running app (WEAVE_MCP_TOKEN), and runs the
  // suite intending to grade against Ollama. Without a third, explicit
  // opt-in, that combination alone must never be enough to let the
  // Anthropic-hardcoded mcp.tools driver actually run — harness.mjs only
  // calls runSession() (the only path that reaches the Anthropic SDK) when
  // sessionSkipReason() returns null, so asserting it stays non-null here is
  // equivalent to asserting no Anthropic call is attempted.
  it("skips loudly, by name, when the explicit opt-in is absent (fake key + token present)", () => {
    vi.stubEnv("WEAVE_MCP_TOKEN", "fake-token");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-fake-key-not-real");
    // EVALS_ALLOW_ANTHROPIC deliberately left unset.
    const reason = sessionSkipReason();
    expect(reason).not.toBeNull();
    expect(reason).toMatch(/EVALS_ALLOW_ANTHROPIC/);
  });

  it("names a missing key distinctly from a missing opt-in", () => {
    vi.stubEnv("WEAVE_MCP_TOKEN", "fake-token");
    expect(sessionSkipReason()).toMatch(/ANTHROPIC_API_KEY/);
  });

  it("names a missing token when nothing is set", () => {
    expect(sessionSkipReason()).toMatch(/WEAVE_MCP_TOKEN/);
  });

  it("is ready only once all three are present", () => {
    vi.stubEnv("WEAVE_MCP_TOKEN", "fake-token");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-fake-key-not-real");
    vi.stubEnv("EVALS_ALLOW_ANTHROPIC", "1");
    expect(sessionSkipReason()).toBeNull();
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

  // The parity pin (council 2026-07-30, C2/F2): one vector list, both guards,
  // identical verdicts. The app's guard is query() itself — a rejection is a
  // throw — so every accepted vector here must also be parseable SPARQL.
  it("reaches the same verdict as the app guard on a shared vector list", () => {
    const nineOptionals = `SELECT ?s WHERE { ${Array.from(
      { length: 9 },
      (_, i) => `OPTIONAL { ?s <http://x/p${String(i)}> ?o${String(i)} }`,
    ).join(" ")} }`;
    const ninePathOps = `SELECT ?s WHERE { ?s ${Array.from(
      { length: 9 },
      (_, i) => `<http://x/p${String(i)}>*`,
    ).join("/")} ?o }`;
    const vectors: [string, boolean][] = [
      ["SELECT * WHERE { ?s ?p ?o } LIMIT 5", true],
      ["ASK { ?s ?p ?o }", true],
      ["PREFIX x: <http://x/>\nSELECT ?s WHERE { ?s x:p ?o }", true],
      ['SELECT * WHERE { ?s ?p "SERVICE" }', true],
      ["INSERT DATA { <urn:a> <urn:b> <urn:c> }", false],
      ["DELETE WHERE { ?s ?p ?o }", false],
      ["SELECT * WHERE { SERVICE <http://x/> { ?s ?p ?o } }", false],
      [`SELECT * WHERE { ?s ?p ?o } # ${"x".repeat(4001)}`, false],
      [nineOptionals, false],
      [ninePathOps, false],
    ];
    for (const [sparql, expected] of vectors) {
      expect(guardVerdict(sparql).ok, `mirror on: ${sparql.slice(0, 60)}`).toBe(expected);
      let appAccepts = true;
      try {
        query(sparql, new Store());
      } catch {
        appAccepts = false;
      }
      expect(appAccepts, `app guard on: ${sparql.slice(0, 60)}`).toBe(expected);
    }
  });
});
