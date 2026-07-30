/**
 * Deterministic checks. Each returns { id, pass, detail } and never throws:
 * a broken output is a failing check, not a crashed run.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { unfence } from "./model.mjs";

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
      parsed = JSON.parse(unfence(output));
      push("json_valid", true);
    } catch (error) {
      push("json_valid", false, String(error));
    }
  }
  if (parsed !== undefined) {
    jsonChecks(checks, parsed, vars, push);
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

function jsonChecks(checks, parsed, vars, push) {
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
    stringsInCheck(spec, parsed, vars, push);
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

function stringsInCheck(spec, parsed, vars, push) {
  const haystack = vars[spec.within_var] ?? "";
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
    (value) => typeof value !== "string" || !haystack.includes(value),
  );
  push(
    `json_strings_in:${spec.path}`,
    missing.length === 0,
    `not verbatim in ${spec.within_var}: ${JSON.stringify(missing.slice(0, 3))}`,
  );
}

/**
 * Checks that must hold in every run (round-3 decision; widened by council
 * 2026-07-30): guard, JSON shape, verbatim quotes, exact json-path expectations
 * (R1: a fabrication check that passes 2 of 3 is a coin flip, not a gate),
 * contract tokens, ontology conformance, and anything the case lists in `gates`.
 */
export function isGate(id, checks) {
  if (
    id === "json_valid" ||
    id === "json_kinds_valid" ||
    id.startsWith("sparql:guard") ||
    id.startsWith("json_strings_in:") ||
    id.startsWith("json_path:") ||
    id.startsWith("must_equal:")
  )
    return true;
  return (checks.gates ?? []).some((gate) => id === gate || id.startsWith(`${gate}:`));
}
