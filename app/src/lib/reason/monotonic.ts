/**
 * The save-time gate: a derivation axiom's SPARQL must be MONOTONE — adding a
 * conclusion can never make an earlier conclusion untrue — because the
 * fixed-point loop (`fixpoint.ts`) never retracts anything it derives.
 *
 * Enforced before save by `lib/axioms/propose.ts scoreAxiomCandidate` (the
 * gate every AI-drafted derivation candidate passes, hit by the interview
 * engine) and re-checked at load by `reason/store.ts loadRulesFrom`: a rule
 * failing at load lands in `skipped` with its message, never silently
 * dropped. `derivationsDerive.ts` and the run route re-run it for the
 * per-axiom verdict a steward sees.
 */
import { assertWithinLimits, queryForm, stripLiteralsAndIris } from "../sparql/store.ts";
import { parseTemplate, splitConstruct, type RuleParts } from "./rules.ts";

export class MonotonicityError extends Error {
  // A plain field, assigned in the body, NOT a `readonly token` parameter
  // property: the seeder imports this module through Node's type stripping,
  // which refuses a parameter property outright, and the container then dies
  // at import. Next compiles the same file for the app, so the failure shows
  // up only in Docker.
  readonly token: string;

  constructor(token: string, detail: string) {
    super(detail);
    this.token = token;
  }
}

/** Token-boundary regexes over the BLINDED body. `UNION` and `FILTER` are
 *  deliberately absent: both are monotone and allowed. `GRAPH` and `FROM` are
 *  present: the runner owns graph choice (finding (f)),
 *  a rule body never names one. */
export const DENYLIST: readonly string[] = [
  "MINUS",
  "EXISTS",
  "NOT EXISTS",
  "BIND",
  "VALUES",
  "BNODE",
  "UUID",
  "STRUUID",
  "IRI(",
  "URI(",
  "GROUP BY",
  "HAVING",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "SAMPLE",
  "GROUP_CONCAT",
  "OPTIONAL",
  "SERVICE",
  "LIMIT",
  "OFFSET",
  "ORDER BY",
  "GRAPH",
  "FROM",
];

// Blinds prefixed names (`bb:count`) and variables (`?graph`, `$graph`)
// before the DENYLIST token scan below. Without this, `\bCOUNT\b` matches
// "count" inside "bb:count" (":" is a non-word char, so the boundary fires
// either side), and `\bGRAPH\b` matches "graph" inside "?graph" the same
// way — refusing monotone rules that merely use a vocabulary term or a
// variable name that happens to spell a denylisted keyword.
const PREFIXED_NAME = /\b[A-Za-z][\w-]*:[A-Za-z_][\w-]*/g;
const VARIABLE = /[?$][A-Za-z_]\w*/g;

function blindNamesAndVars(text: string): string {
  return text.replace(PREFIXED_NAME, "_").replace(VARIABLE, "_");
}

function escapeRe(token: string): string {
  return token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `IRI(`/`URI(` keep their literal `(`; every other token is checked with a
 *  trailing word boundary so `COUNT` does not also match `COUNTRY`. */
function tokenRegex(token: string): RegExp {
  const endsWithParen = token.endsWith("(");
  const body = escapeRe(endsWithParen ? token.slice(0, -1) : token);
  const suffix = endsWithParen ? "\\(" : "\\b";
  return new RegExp(`\\b${body}${suffix}`, "i");
}

// ponytail: this is a conservative syntactic gate, not a semantic one — it
// rejects some legitimately monotone rules (EXISTS in positive position,
// aggregate-free OPTIONAL). The direction of error is safe (it only ever
// refuses, never wrongly admits), and the fixpoint caps (fixpoint.ts CAPS)
// bound even a gate mistake: with no IRI minting anywhere in this module, no
// infinite chase is reachable even if the gate is wrong. Upgrade path:
// `sparqljs` as a dev-time AST check, if this ever blocks a rule an author
// actually needs. The EYE differential (eye.differential.test.ts) is what
// makes the soundness claim credible; this regex is what makes it cheap.

/** Throws `MonotonicityError` naming the offending token, or returns the
 *  validated parts. Checks, in order: form is CONSTRUCT; within the query
 *  caps; splits cleanly; no denylisted token in the (blinded) body; no `[`/
 *  `_:` in the template; every template `?var` occurs in the body. */
export function assertMonotonic(sparql: string): RuleParts {
  if (queryForm(sparql) !== "CONSTRUCT") {
    throw new MonotonicityError(
      queryForm(sparql) || "(none)",
      `a derivation rule must be a CONSTRUCT query, got '${queryForm(sparql) || "(none)"}'`,
    );
  }
  try {
    assertWithinLimits(sparql);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new MonotonicityError("LIMITS", `rule exceeds the query limits: ${detail}`);
  }
  const parts = splitConstruct(sparql);
  const blindBody = blindNamesAndVars(stripLiteralsAndIris(parts.body));
  for (const token of DENYLIST) {
    if (tokenRegex(token).test(blindBody)) {
      throw new MonotonicityError(
        token,
        `rule body uses '${token}', which is not monotone (or not permitted): the runner owns graph choice and every non-monotone construct is refused`,
      );
    }
  }
  if (/\[/.test(parts.template)) {
    throw new MonotonicityError(
      "[",
      "rule template may not use a blank node collection '['",
    );
  }
  if (/_:/.test(parts.template)) {
    throw new MonotonicityError("_:", "rule template may not mint a blank node '_:'");
  }
  const templateVars = new Set(
    [...parts.template.matchAll(/\?([A-Za-z_]\w*)/g)].map((m) => m[1]),
  );
  const bodyVars = new Set(
    [...parts.body.matchAll(/\?([A-Za-z_]\w*)/g)].map((m) => m[1]),
  );
  for (const v of templateVars) {
    if (!bodyVars.has(v)) {
      throw new MonotonicityError(
        `?${v}`,
        `template variable '?${v}' never occurs in the body: the gate guarantees every template var is bound`,
      );
    }
  }
  // parseTemplate is run for its side effect of validating the template can
  // be parsed at all (throws RuleParseError, which propagates as-is — a
  // template a rule author cannot even write is not this gate's job to
  // re-wrap).
  parseTemplate(parts.template, parts.prologue);
  return parts;
}
