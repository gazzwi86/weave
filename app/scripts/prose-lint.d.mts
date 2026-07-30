/** Hand-written types for prose-lint.mjs — src/lib/prose/validate.ts imports it. */
export interface ProseViolation {
  file: string;
  line: number;
  rule: string;
  excerpt: string;
}

export function lintText(
  text: string,
  tier: "strict" | "relaxed",
  file: string,
): ProseViolation[];

export function classify(rel: string): "strict" | "relaxed" | "exempt";
