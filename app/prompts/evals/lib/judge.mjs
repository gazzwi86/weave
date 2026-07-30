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

import { complete, unfence } from "./model.mjs";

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
  let verdict;
  try {
    verdict = JSON.parse(unfence(await complete(spec.model, prompt)));
  } catch (error) {
    return { id, pass: false, detail: `judge verdict unparseable: ${error}` };
  }
  if (spec.type === "binary") {
    return {
      id,
      // null = judge could not tell; count it as a pass so an uncertain judge
      // cannot fail a case, and surface it in the detail for transcript review.
      pass: verdict.pass !== false,
      detail:
        verdict.pass === null
          ? `judge unsure: ${verdict.reason}`
          : `${verdict.reason ?? ""} ${JSON.stringify(verdict.offenders ?? [])}`,
    };
  }
  return {
    id,
    pass: verdict.score === null ? true : verdict.score >= (spec.min ?? 3),
    detail: `score ${verdict.score} (min ${spec.min ?? 3}): ${verdict.reason ?? ""}`,
  };
}
