/**
 * LLM-judge checks, commissioned 2026-07-30 (README §Scoring has the policy and
 * the PoC evidence). Tiering rule: haiku for binary dims, sonnet for anchored
 * 1-5 dims and prose from opus generators. One isolated judge call per
 * dimension, rubric text from rubrics/<name>.md, verdict as strict JSON with a
 * null escape hatch. Scale dims pass on a band (>= min), never point equality:
 * the PoC showed +/-1 variance across judge tiers on 1-5 scores.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  complete,
  ModelUnavailableError,
  NoProviderConnectedError,
  unfenceJson,
} from "./model.mjs";

const rubricsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "rubrics",
);

const VERDICT_SHAPES = {
  binary: `{"pass": true | false | null, "offenders": ["..."], "reason": "one sentence"}`,
  scale: `{"score": 1-5 | null, "reason": "one sentence"}`,
};

/** Run one judge dimension. Returns { id, pass, detail }. */
export async function runJudge(spec, output, judgeContext) {
  const rubric = await readFile(path.join(rubricsDir, `${spec.rubric}.md`), "utf8");
  const prompt = [
    "You grade one model output against a rubric. Grade ONLY the dimension below,",
    "strictly and independently. If you cannot tell, use null and say why.",
    "",
    rubric.replaceAll("{{context}}", judgeContext ?? "").replaceAll("{{output}}", output),
    "",
    `Your entire reply must be exactly this JSON, nothing else: ${VERDICT_SHAPES[spec.type]}`,
  ].join("\n");

  const id = `judge:${spec.dim}`;
  let raw;
  try {
    // Judges pin a fixed model (no tier of their own — see model.mjs). No
    // connected provider offering it is a workspace-shape gap, not a bad
    // verdict: abstain (pass: null) rather than fail or crash the run, the
    // same escape hatch a judge's own "cannot tell" verdict uses.
    raw = await complete(undefined, spec.model, prompt);
  } catch (error) {
    if (
      error instanceof NoProviderConnectedError ||
      error instanceof ModelUnavailableError
    ) {
      return { id, pass: null, detail: `judge abstained: ${error.message}` };
    }
    throw error;
  }
  let verdict;
  try {
    verdict = JSON.parse(unfenceJson(raw));
  } catch (error) {
    return { id, pass: false, detail: `judge verdict unparseable: ${error}` };
  }
  // Abstain semantics (council 2026-07-30, M2/C4): an explicit null is an
  // ABSTAIN — pass: null, excluded from the run count by the harness, and a
  // case where every run abstains fails. Off-shape verdicts (missing key,
  // wrong type) are failures: `pass !== false` let any malformed reply count
  // as a yes, which made an always-shrugging judge a green light.
  if (spec.type === "binary") {
    if (verdict.pass === null) {
      return { id, pass: null, detail: `judge abstained: ${verdict.reason ?? ""}` };
    }
    if (typeof verdict.pass !== "boolean") {
      return { id, pass: false, detail: "judge verdict off-shape: no boolean pass" };
    }
    return {
      id,
      pass: verdict.pass,
      detail: `${verdict.reason ?? ""} ${JSON.stringify(verdict.offenders ?? [])}`,
    };
  }
  if (verdict.score === null) {
    return { id, pass: null, detail: `judge abstained: ${verdict.reason ?? ""}` };
  }
  if (typeof verdict.score !== "number" || verdict.score < 1 || verdict.score > 5) {
    return { id, pass: false, detail: "judge verdict off-shape: score not 1-5" };
  }
  return {
    id,
    pass: verdict.score >= (spec.min ?? 3),
    detail: `score ${verdict.score} (min ${spec.min ?? 3}): ${verdict.reason ?? ""}`,
  };
}
