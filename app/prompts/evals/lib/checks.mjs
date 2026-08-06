/**
 * Deterministic checks. Each returns { id, pass, detail } and never throws:
 * a broken output is a failing check, not a crashed run.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { unfence, unfenceJson } from "./model.mjs";

// The 17 kind ids, regenerated from the seed by fixtures/gen.mjs — the
// conformance vocabulary for json_kinds_valid (council 2026-07-30, O3).
const kindsPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "fixtures",
  "kinds.json",
);
let kindIds;
const knownKinds = () => {
  kindIds ??= new Set(JSON.parse(readFileSync(kindsPath, "utf8")));
  return kindIds;
};

const byPath = (value, dotted) => {
  let current = value;
  for (const segment of dotted.split(".")) {
    if (current == null) return undefined;
    current = current[segment];
  }
  return current;
};

/** `candidates.*.quote` — every match of a `*`-fanned path. */
const byPathAll = (value, dotted) => {
  if (dotted === "") return [value];
  const [head, ...rest] = dotted.split(".");
  if (head === undefined) return [value];
  if (head === "*") {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => byPathAll(item, rest.join(".")));
  }
  if (value == null) return [];
  return rest.length === 0 ? [value[head]] : byPathAll(value[head], rest.join("."));
};

/**
 * Run every deterministic check a case declares against one output.
 *
 * `transcript` is optional and only the verbatim-quote gate reads it. A prompt
 * with tools can legitimately quote a page it FETCHED, which by definition is
 * not in any `vars` value: drift.detect says so in as many words ("verbatim
 * from an excerpt below or from a page you fetched"). The gate's rule is not
 * "quote the input", it is "quote something you were actually shown", so what
 * the model was shown now includes what its tools handed back.
 */
export function runChecks(checks, output, vars = {}, transcript = null) {
  const results = [];
  const push = (id, pass, detail = "") => results.push({ id, pass, detail });

  for (const needle of checks.must_quote ?? []) {
    push(`must_quote:${needle}`, output.includes(needle), "substring absent");
  }
  for (const needle of checks.must_not ?? []) {
    push(`must_not:${needle}`, !output.includes(needle), "forbidden substring present");
  }
  // Exact equality on the unfenced, trimmed output — for contract tokens the app
  // branches on exactly (ask/route.ts compares fixed !== "CANNOT_REPAIR", so a
  // token wrapped in prose is a production failure a substring check would pass).
  if (checks.must_equal !== undefined) {
    const got = unfence(output).trim();
    push(
      `must_equal:${checks.must_equal}`,
      got === checks.must_equal,
      `expected exactly ${JSON.stringify(checks.must_equal)}, got ${JSON.stringify(got.slice(0, 80))}`,
    );
  }

  const wantsJson =
    checks.json_valid === true ||
    checks.json_path_equals !== undefined ||
    checks.json_strings_in !== undefined ||
    checks.json_kinds_valid === true;
  let parsed;
  if (wantsJson) {
    try {
      // unfenceJson, not unfence: the JSON prompts reach JSON.parse through the
      // app's unfenceJson, which falls back to the first balanced braces when a
      // model answers with prose around unfenced JSON.
      parsed = JSON.parse(unfenceJson(output));
      push("json_valid", true);
    } catch (error) {
      push("json_valid", false, String(error));
    }
  }
  if (parsed !== undefined) {
    jsonChecks(checks, parsed, vars, push, transcript);
  } else {
    for (const pathExpr of Object.keys(checks.json_path_equals ?? {})) {
      push(`json_path:${pathExpr}`, false, "output was not valid JSON");
    }
    for (const spec of checks.json_strings_in ?? []) {
      push(`json_strings_in:${spec.path}`, false, "output was not valid JSON");
    }
    if (checks.json_kinds_valid === true) {
      push("json_kinds_valid", false, "output was not valid JSON");
    }
  }
  return results;
}

function jsonChecks(checks, parsed, vars, push, transcript) {
  for (const [pathExpr, expected] of Object.entries(checks.json_path_equals ?? {})) {
    const actual = byPath(parsed, pathExpr);
    push(
      `json_path:${pathExpr}`,
      JSON.stringify(actual) === JSON.stringify(expected),
      `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
  // The verbatim-quote gate: every string the fanned path finds must appear
  // character-for-character inside the named var (e.g. candidate quotes in
  // document_text), or inside a result one of the model's own tool calls
  // returned. A paraphrased or fabricated quote fails deterministically, no
  // judge needed — this is the harness twin of extract.ts captureAnchor.
  for (const spec of checks.json_strings_in ?? []) {
    stringsInCheck(spec, parsed, vars, push, toolText(transcript));
  }
  // Ontology conformance (council 2026-07-30, O3): every candidate's kind must
  // be a real kind id, unless that candidate flags itself unknown_type with a
  // non-empty suggested name. Membership only — domain/range fit stays with
  // the app's SHACL layer.
  if (checks.json_kinds_valid === true) {
    const bad = byPathAll(parsed, "candidates.*").filter(
      (c) =>
        !(typeof c?.unknown_type === "string" && c.unknown_type.length > 0) &&
        !knownKinds().has(c?.kind),
    );
    push(
      "json_kinds_valid",
      bad.length === 0,
      `kinds outside the ontology: ${JSON.stringify(bad.map((c) => c?.kind).slice(0, 3))}`,
    );
  }
}

/** Everything the model's tools handed back this run, as one searchable string. */
const toolText = (transcript) =>
  (transcript?.calls ?? [])
    .map((call) => call.result ?? "")
    .filter((text) => text !== "")
    .join("\n");

/**
 * Whitespace-insensitive comparison, both sides, because that is what quote
 * anchoring does in the app: a model that re-wraps a quoted paragraph, or
 * folds a newline into a space, has not fabricated anything. Byte-exact
 * matching failed those and passed nothing extra.
 */
const flat = (text) => text.replace(/\s+/g, " ").trim();

function stringsInCheck(spec, parsed, vars, push, fromTools = "") {
  const haystack = flat(`${vars[spec.within_var] ?? ""}\n${fromTools}`);
  const values = byPathAll(parsed, spec.path);
  // Zero matches is a FAIL unless the case says an empty extraction is the
  // right answer (allow_empty) — otherwise refusing to answer would count
  // as perfect grounding (council 2026-07-30, C3).
  if (values.length === 0) {
    push(
      `json_strings_in:${spec.path}`,
      spec.allow_empty === true,
      "path matched nothing; set allow_empty if an empty answer is correct",
    );
    return;
  }
  const missing = values.filter(
    (value) => typeof value !== "string" || !haystack.includes(flat(value)),
  );
  push(
    `json_strings_in:${spec.path}`,
    missing.length === 0,
    `not verbatim in ${spec.within_var}${fromTools === "" ? "" : " or any tool result"}: ${JSON.stringify(missing.slice(0, 3))}`,
  );
}

/**
 * Tool-transcript checks. The other eight graders read one final output, which
 * cannot tell a model that looked an IRI up from one that guessed it correctly.
 * These read the transcript instead: `{ calls: [{ name, args }], outOfSteps }`,
 * produced either by the fixture-backed loop in model.mjs or by the MCP driver
 * in session.mjs, which return the same shape on purpose.
 *
 * `transcript` is null when the case could not run tools at all (the prompt
 * declares none). Every check then ABSTAINS — pass: null, the same escape hatch
 * judge.mjs uses, which shrinks the denominator instead of scoring. A tool check
 * that could not run must never read as a pass, and "no tool was available" is
 * not the same finding as "the model did not call one".
 */
export function runToolChecks(checks, transcript) {
  const results = [];
  const specs = toolSpecs(checks);
  if (specs.length === 0) return results;
  if (transcript === null) {
    return specs.map(({ id }) => ({
      id,
      pass: null,
      detail: "abstained: this case ran no tool loop (its prompt declares no tools)",
    }));
  }
  const names = transcript.calls.map((c) => c.name);
  for (const want of checks.tool_called ?? []) {
    results.push(calledCheck(want, names));
  }
  for (const name of checks.tool_not_called ?? []) {
    results.push({
      id: `tool_not_called:${name}`,
      pass: !names.includes(name),
      detail: "the prompt reached for a tool it must not use",
    });
  }
  if (checks.tool_args_valid === true) results.push(argsCheck(transcript));
  if (checks.tool_budget !== undefined) {
    const budget = checks.tool_budget;
    results.push({
      id: `tool_budget:${budget}`,
      pass: names.length <= budget && !transcript.outOfSteps,
      detail: transcript.outOfSteps
        ? `spent every step without answering, calling: ${names.join(", ")}`
        : `made ${names.length} tool calls, budget ${budget}: ${names.join(", ")}`,
    });
  }
  return results;
}

/** Every id `runToolChecks` will emit, without a transcript — for the abstain path. */
function toolSpecs(checks) {
  const ids = [
    ...(checks.tool_called ?? []).map((want) => calledId(want)),
    ...(checks.tool_not_called ?? []).map((name) => `tool_not_called:${name}`),
    ...(checks.tool_args_valid === true ? ["tool_args_valid"] : []),
    ...(checks.tool_budget === undefined ? [] : [`tool_budget:${checks.tool_budget}`]),
  ];
  return ids.map((id) => ({ id }));
}

const calledId = (want) =>
  typeof want === "string"
    ? `tool_called:${want}`
    : `tool_called:${want.name} after ${want.after}`;

/**
 * `"search"` asserts the tool was called at all. `{ name, after }` additionally
 * asserts ORDER: the first `name` call came after the first `after` call, which
 * is the difference between looking an IRI up and then using it, and using an
 * IRI and looking it up afterwards to justify it.
 */
function calledCheck(want, names) {
  const id = calledId(want);
  if (typeof want === "string") {
    return { id, pass: names.includes(want), detail: "never called" };
  }
  const at = names.indexOf(want.name);
  const after = names.indexOf(want.after);
  return {
    id,
    pass: at !== -1 && after !== -1 && after < at,
    detail: `call order was: ${names.join(", ") || "(no tools called)"}`,
  };
}

/**
 * Every recorded call's arguments parse against that tool's schema. Fabricated
 * arguments — an invented field, a string where a number belongs, a whole
 * argument object hallucinated as prose — are the classic small-model failure,
 * and the final answer can look perfectly reasonable on top of them.
 *
 * Calls to tools the harness holds no schema for (the write half of the MCP
 * surface, which only the mcp.tools driver can reach) contribute nothing. If NO
 * call had a schema to check, the result ABSTAINS rather than passing vacuously.
 */
const issueText = (error) =>
  error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join("; ");

function argsCheck(transcript) {
  const id = "tool_args_valid";
  const bad = [];
  let checked = 0;
  for (const call of transcript.calls) {
    const schema = transcript.schemas?.[call.name];
    if (schema === undefined) continue;
    checked += 1;
    if (call.args === null) {
      bad.push(`${call.name}: arguments were not JSON`);
      continue;
    }
    const parsed = schema.safeParse(call.args);
    if (!parsed.success) bad.push(`${call.name}: ${issueText(parsed.error)}`);
  }
  if (checked === 0) {
    return {
      id,
      pass: null,
      detail: "abstained: no call reached a tool this harness has a schema for",
    };
  }
  return { id, pass: bad.length === 0, detail: bad.slice(0, 3).join(" | ") };
}

/**
 * Checks that must hold in every run (round-3 decision; widened by council
 * 2026-07-30): guard, JSON shape, verbatim quotes, exact json-path expectations
 * (R1: a fabrication check that passes 2 of 3 is a coin flip, not a gate),
 * contract tokens, ontology conformance, and anything the case lists in `gates`.
 *
 * Two of the tool checks join them. `tool_not_called` is a refusal boundary — a
 * prompt that reaches for a forbidden tool once in three runs has reached for
 * it. `tool_args_valid` is a fabrication check, and R1 applies to it verbatim.
 * `tool_called` and `tool_budget` are behavioural, so 2-of-3 is right for them
 * unless a case names them in `gates`.
 */
export function isGate(id, checks) {
  if (
    id === "json_valid" ||
    id === "json_kinds_valid" ||
    id === "tool_args_valid" ||
    id.startsWith("sparql:guard") ||
    id.startsWith("json_strings_in:") ||
    id.startsWith("json_path:") ||
    id.startsWith("must_equal:") ||
    id.startsWith("tool_not_called:")
  )
    return true;
  return (checks.gates ?? []).some((gate) => id === gate || id.startsWith(`${gate}:`));
}
