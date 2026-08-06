/**
 * Agent-output prose validator (.SPEC.md §9 "Prose style"). The linter that
 * gates the repo corpus also checks what our agents write: model output gets
 * one lint pass and, on violations, one bounded repair retry. Prompt-only
 * enforcement degrades on long outputs, so the check lives in code.
 */
import { complete, type CallOptions, type Tier } from "@/lib/ai/complete";

import { lintText, type ProseViolation } from "../../../scripts/prose-lint.mjs";

/**
 * Condensed prose-style block for agent system prompts. The full standard is
 * docs/standards/prose-style.md; this is the ~120-word version a prompt can
 * carry without drowning its task instructions.
 */
export const STYLE_BLOCK = `
Prose style (mandatory for any prose you write):
- Short sentences, one idea each. Active voice, named actors, simple tense.
- Plain words: \`use\` not \`utilize\`, \`before\` not \`prior to\`, \`to\` not \`in order to\`.
- Never use the em dash or the en dash. Use a colon, a comma, parentheses or a new sentence.
- No marketing adjectives (\`seamless\`, \`robust\`, \`powerful\`), no hedges
  (\`it is worth noting\`), no LLM filler (\`delve\`, \`tapestry\`, \`pivotal\`,
  \`foster\`, \`showcase\`).
- No \`not just X but Y\` framing, no \`In conclusion\` openers, no closing recaps.
- One name per thing: reuse the glossary term, never a synonym.
- State the concrete fact, number or path. Delete any sentence a reader does not act on.
`.trim();

export type { ProseViolation };

/** Relaxed-tier lint (word lists, dashes, sentence cap) over one text. */
export function lintProse(text: string, label = "agent-output"): ProseViolation[] {
  return lintText(text, "relaxed", label);
}

/** Human/agent-readable one-line-per-violation report. */
export function formatViolations(violations: ProseViolation[]): string {
  return violations.map((v) => `- ${v.rule}: "${v.excerpt}"`).join("\n");
}

/**
 * `complete()` with the output validator: lint the draft, and on violations ask
 * the model once to repair the FORM (meaning unchanged), then return the repair
 * whether or not it is fully clean — one retry is the bound, review is the gate.
 */
export async function completeProse(
  tier: Tier,
  prompt: string,
  completeFn: typeof complete = complete,
  opts: CallOptions = {},
): Promise<{ text: string; violations: ProseViolation[]; repaired: boolean }> {
  const { text: first } = await completeFn(tier, prompt, undefined, opts);
  const firstViolations = lintProse(first);
  if (firstViolations.length === 0) {
    return { text: first, violations: [], repaired: false };
  }
  const repairPrompt =
    `Rewrite the text below so it passes the prose rules. Fix only the FORM: ` +
    `keep every fact, name, number and link exactly as written. ` +
    `Return the rewritten text only, no commentary.\n\n` +
    `Rules:\n${STYLE_BLOCK}\n\n` +
    `Violations found:\n${formatViolations(firstViolations)}\n\n` +
    `Text:\n${first}`;
  const { text: second } = await completeFn(tier, repairPrompt, undefined, opts);
  return { text: second, violations: lintProse(second), repaired: true };
}
