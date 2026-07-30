/**
 * Deterministic checks. Each returns { id, pass, detail } and never throws:
 * a broken output is a failing check, not a crashed run.
 */
import { unfence } from "./model.mjs";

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
  const [head, ...rest] = dotted.split(".");
  if (head === undefined) return [value];
  if (head === "*") {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => byPathAll(item, rest.join(".")));
  }
  if (value == null) return [];
  return rest.length === 0 ? [value[head]] : byPathAll(value[head], rest.join("."));
};

/** Run every deterministic check a case declares against one output. */
export function runChecks(checks, output, vars = {}) {
  const results = [];
  const push = (id, pass, detail = "") => results.push({ id, pass, detail });

  for (const needle of checks.must_quote ?? []) {
    push(`must_quote:${needle}`, output.includes(needle), "substring absent");
  }
  for (const needle of checks.must_not ?? []) {
    push(`must_not:${needle}`, !output.includes(needle), "forbidden substring present");
  }

  const wantsJson =
    checks.json_valid === true ||
    checks.json_path_equals !== undefined ||
    checks.json_strings_in !== undefined;
  let parsed;
  if (wantsJson) {
    try {
      parsed = JSON.parse(unfence(output));
      push("json_valid", true);
    } catch (error) {
      push("json_valid", false, String(error));
    }
  }
  if (parsed !== undefined) {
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
    // document_text). A paraphrased or fabricated quote fails deterministically,
    // no judge needed — this is the harness twin of extract.ts captureAnchor.
    for (const spec of checks.json_strings_in ?? []) {
      const haystack = vars[spec.within_var] ?? "";
      const values = byPathAll(parsed, spec.path);
      const missing = values.filter(
        (value) => typeof value !== "string" || !haystack.includes(value),
      );
      push(
        `json_strings_in:${spec.path}`,
        missing.length === 0,
        `not verbatim in ${spec.within_var}: ${JSON.stringify(missing.slice(0, 3))}`,
      );
    }
  } else {
    for (const pathExpr of Object.keys(checks.json_path_equals ?? {})) {
      push(`json_path:${pathExpr}`, false, "output was not valid JSON");
    }
    for (const spec of checks.json_strings_in ?? []) {
      push(`json_strings_in:${spec.path}`, false, "output was not valid JSON");
    }
  }
  return results;
}

/** Checks that must hold in every run (round-3 decision): guard, JSON shape, and anything the case lists in `gates`. */
export function isGate(id, checks) {
  if (
    id === "json_valid" ||
    id.startsWith("sparql:guard") ||
    id.startsWith("json_strings_in:")
  )
    return true;
  return (checks.gates ?? []).some((gate) => id === gate || id.startsWith(`${gate}:`));
}
