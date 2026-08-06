/**
 * The eval harness's plain-JS graders, unit-tested without a model or a key.
 * The parity block pins prompts/evals/lib/render.mjs to the real loader: the
 * harness duplicates it (node runtime, no TS), so drift between the two is a
 * silent way for evals to grade a prompt the app never renders.
 */
import { readFile } from "node:fs/promises";

import { Store } from "oxigraph";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { unfence as appUnfence, unfenceJson as appUnfenceJson } from "../ai/complete";
import { STYLE_BLOCK } from "../prose/validate";

import {
  isGate,
  runChecks,
  runToolChecks,
  type CaseChecks,
  type ToolTranscript,
} from "../../../prompts/evals/lib/checks.mjs";
import {
  loadPrompt as harnessLoad,
  render as harnessRender,
} from "../../../prompts/evals/lib/render.mjs";
import {
  unfence as harnessUnfence,
  unfenceJson as harnessUnfenceJson,
} from "../../../prompts/evals/lib/model.mjs";
import { sessionSkipReason } from "../../../prompts/evals/lib/session.mjs";
import { guardVerdict } from "../../../prompts/evals/lib/sparql.mjs";
import {
  fixtureTools,
  FIXTURE_TOOLS,
  TOOL_SCHEMAS,
} from "../../../prompts/evals/lib/tools.mjs";
import { GRAPH_TOOLS } from "../tools/registry";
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

  // drift.detect tells the model a wiki_quote may come "from an excerpt below
  // or from a page you fetched". A page it fetched is by definition not in
  // wiki_excerpts, so a gate reading only the vars would fail the exact
  // behaviour the prompt asks for. The rule is "quote what you were shown".
  it("accepts a verbatim quote from a tool result, not only from the named var", () => {
    const checks = {
      json_strings_in: [
        { path: "contradictions.*.wiki_quote", within_var: "wiki_excerpts" },
      ],
    };
    const vars = { wiki_excerpts: "Payroll stays in-house." };
    const output = '{"contradictions":[{"wiki_quote":"Deputy now runs the pay cycle."}]}';
    const transcript = {
      calls: [
        {
          name: "get_wiki_page",
          args: { path: "domains/admin/payroll-runbook" },
          result: '{"body":"Deputy now runs the pay cycle."}',
        },
      ],
      finalText: "",
      outOfSteps: false,
    };
    expect(runChecks(checks, output, vars).every((r) => r.pass)).toBe(false);
    expect(runChecks(checks, output, vars, transcript).every((r) => r.pass)).toBe(true);
    // Still a fabrication gate: a quote in NEITHER place fails with a tool
    // transcript present, exactly as it does without one.
    const invented =
      '{"contradictions":[{"wiki_quote":"Payroll moved to Xero in March."}]}';
    expect(runChecks(checks, invented, vars, transcript).every((r) => r.pass)).toBe(
      false,
    );
  });

  // Quote anchoring normalises whitespace on both sides, so the gate does too:
  // a model that re-wraps a quoted paragraph has not fabricated anything, and
  // failing it taught nothing except that the source had a newline in it.
  it("ignores whitespace differences in a quote, but not different words", () => {
    const checks = {
      json_strings_in: [{ path: "candidates.*.quote", within_var: "document_text" }],
    };
    const vars = { document_text: "Rosa owns\n  the supplier vetting process." };
    const rewrapped =
      '{"candidates":[{"quote":"Rosa owns the supplier vetting process."}]}';
    expect(runChecks(checks, rewrapped, vars).every((r) => r.pass)).toBe(true);
    const reworded =
      '{"candidates":[{"quote":"Rosa runs the supplier vetting process."}]}';
    expect(runChecks(checks, reworded, vars).every((r) => r.pass)).toBe(false);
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

describe("tool-transcript checks", () => {
  const transcript = (calls: { name: string; args: unknown }[], outOfSteps = false) => ({
    calls,
    finalText: "",
    outOfSteps,
    schemas: TOOL_SCHEMAS,
  });
  const grade = (checks: CaseChecks, t: ToolTranscript | null) =>
    Object.fromEntries(runToolChecks(checks, t).map((r) => [r.id, r.pass]));

  it("grades whether a tool was called at all", () => {
    const calls = [{ name: "search", args: { query: "cloud" } }];
    expect(grade({ tool_called: ["search"] }, transcript(calls))).toEqual({
      "tool_called:search": true,
    });
    expect(grade({ tool_called: ["search"] }, transcript([]))).toEqual({
      "tool_called:search": false,
    });
  });

  // The whole point of the ordered form: a model that opens an IRI and only
  // then searches for it recited the IRI from memory, and the unordered check
  // cannot tell that apart from a real lookup.
  it("grades call ORDER, not just membership", () => {
    const spec = { tool_called: [{ name: "get_entity", after: "search" }] };
    const lookedUp = transcript([
      { name: "search", args: { query: "payroll" } },
      { name: "get_entity", args: { iri: "bellbird:process/payroll-run" } },
    ]);
    const recited = transcript([
      { name: "get_entity", args: { iri: "bellbird:process/payroll-run" } },
      { name: "search", args: { query: "payroll" } },
    ]);
    expect(grade(spec, lookedUp)).toEqual({
      "tool_called:get_entity after search": true,
    });
    expect(grade(spec, recited)).toEqual({
      "tool_called:get_entity after search": false,
    });
  });

  it("fails tool_not_called when the forbidden tool was reached for", () => {
    const spec = { tool_not_called: ["search"] };
    expect(grade(spec, transcript([]))).toEqual({ "tool_not_called:search": true });
    expect(grade(spec, transcript([{ name: "search", args: { query: "x" } }]))).toEqual({
      "tool_not_called:search": false,
    });
  });

  it("validates arguments against the tool's schema, and abstains with no schema", () => {
    const spec = { tool_args_valid: true };
    expect(
      grade(spec, transcript([{ name: "search", args: { query: "cloud" } }])),
    ).toEqual({ tool_args_valid: true });
    // Fabricated arguments: right tool, invented shape.
    expect(
      grade(spec, transcript([{ name: "search", args: { q: "cloud", limit: 5 } }])),
    ).toEqual({ tool_args_valid: false });
    // Unparseable arguments arrive as null from the OpenAI-compatible loop.
    expect(grade(spec, transcript([{ name: "search", args: null }]))).toEqual({
      tool_args_valid: false,
    });
    // A write tool only the MCP driver can reach: nothing to check, so ABSTAIN
    // rather than pass vacuously.
    expect(
      grade(spec, transcript([{ name: "open_proposal", args: { title: "x" } }])),
    ).toEqual({ tool_args_valid: null });
  });

  it("fails the step budget on too many calls, and on spending every step", () => {
    const twelve = Array.from({ length: 12 }, () => ({
      name: "search",
      args: { query: "x" },
    }));
    expect(grade({ tool_budget: 3 }, transcript(twelve))).toEqual({
      "tool_budget:3": false,
    });
    expect(grade({ tool_budget: 3 }, transcript(twelve.slice(0, 2)))).toEqual({
      "tool_budget:3": true,
    });
    // Within budget by count, but the loop ended still asking for tools: the
    // answer the model would have written does not exist (StepBudgetError).
    expect(grade({ tool_budget: 3 }, transcript(twelve.slice(0, 2), true))).toEqual({
      "tool_budget:3": false,
    });
  });

  // The judge's pass: null semantics, reused. A case whose prompt declares no
  // tools ran no loop, and "could not run" must never score as "passed".
  it("abstains, never passes, when the case ran no tool loop", () => {
    expect(
      grade(
        {
          tool_called: ["search"],
          tool_not_called: ["get_entity"],
          tool_args_valid: true,
          tool_budget: 2,
        },
        null,
      ),
    ).toEqual({
      "tool_called:search": null,
      "tool_not_called:get_entity": null,
      tool_args_valid: null,
      "tool_budget:2": null,
    });
  });

  it("treats the refusal boundary and the fabrication check as gates", () => {
    expect(isGate("tool_not_called:open_proposal", {})).toBe(true);
    expect(isGate("tool_args_valid", {})).toBe(true);
    expect(isGate("tool_called:search", {})).toBe(false);
    expect(isGate("tool_budget:3", {})).toBe(false);
    expect(isGate("tool_called:search", { gates: ["tool_called"] })).toBe(true);
  });
});

describe("payload extraction mirrors the app", () => {
  // The harness used to strip only a fence wrapping the whole reply. The app
  // takes the FIRST fence of the reasoning-stripped reply, and a tool-capable
  // local model routinely prints a tool call as a JSON fence before its real
  // answer. Grading the raw reply while production grades the first fence is an
  // eval measuring a pipeline nobody runs, so one vector list pins both.
  const vectors = [
    "```sparql\nSELECT * WHERE { ?s ?p ?o }\n```",
    'Here you go:\n```json\n{"name":"get_entity"}\n```\nand then some prose.',
    "<think>the user wants a query</think>\n```sparql\nASK { ?s ?p ?o }\n```",
    "CANNOT_REPAIR",
    'no fence at all, just {"a":1} inline',
  ];
  it.each(vectors)("unfences %j the way the app does", (text) => {
    expect(harnessUnfence(text)).toBe(appUnfence(text));
  });
  it.each(vectors.filter((t) => t.includes("{")))(
    "unfences %j as JSON the way the app does",
    (text) => {
      expect(harnessUnfenceJson(text)).toBe(appUnfenceJson(text));
    },
  );

  // The ONE deliberate divergence. A reply that is nothing but unterminated
  // reasoning is an app-side error (EmptyModelOutputError, surfaced to a user).
  // In the harness it must be a FAILING CHECK, never a thrown run: "a broken
  // output is a failing check, not a crashed run" (lib/checks.mjs header).
  it("returns empty where the app throws, so a broken reply fails a check", () => {
    const truncated = "<thinking>unterminated reasoning, no closer, ceiling hit";
    expect(() => appUnfence(truncated)).toThrow();
    expect(harnessUnfence(truncated)).toBe("");
    expect(runChecks({ must_equal: "CANNOT_REPAIR" }, truncated)[0].pass).toBe(false);
  });
});

describe("fixture tools mirror the registry", () => {
  const jsonSchemaOf = (shape: z.ZodRawShape) => z.toJSONSchema(z.object(shape));

  it("keeps every harness tool's name, description and input schema equal to the registry's", () => {
    for (const [name, def] of Object.entries(FIXTURE_TOOLS)) {
      const real = GRAPH_TOOLS[name as keyof typeof GRAPH_TOOLS];
      expect(real, `registry has no tool '${name}'`).toBeDefined();
      expect(real.access, `'${name}' must stay a read tool`).toBe("read");
      expect(real.description).toBe(def.description);
      expect(z.toJSONSchema(def.schema)).toEqual(jsonSchemaOf(real.inputSchema));
    }
  });

  // The drift that actually bites: a prompt declares a tool, the app hands it
  // the real one, and the harness has nothing to answer with. fixtureTools
  // throws rather than grading a tool that cannot reply.
  it.each([
    "interview.probe",
    "nl2sparql.generate",
    "nl2sparql.repair",
    "drift.detect",
    "ingest.extract",
    "insights.suggest",
  ])("implements every tool %s declares", async (name) => {
    const declared = (await harnessLoad(name)).meta.tools as string[];
    expect(declared.length).toBeGreaterThan(0);
    await expect(fixtureTools(declared)).resolves.toBeDefined();
  });

  it("refuses a tool it cannot answer instead of grading silence", async () => {
    await expect(fixtureTools(["propose_mutations"])).rejects.toThrow(/do not implement/);
  });

  // Determinism is the whole reason these read a committed TTL: the same case
  // must grade the same way tomorrow.
  it("answers from the committed fixture graph, identically every time", async () => {
    const tools = await fixtureTools(["search"]);
    const once = await tools.search.execute({ query: "AWS-only cloud" });
    const twice = await tools.search.execute({ query: "AWS-only cloud" });
    expect(once).toBe(twice);
    expect(once).toContain("no second provider without an exception record");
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
