export interface CheckResult {
  id: string;
  // null is a judge abstain; deterministic checks are always boolean.
  pass: boolean | null;
  detail?: string;
}
export interface CaseChecks {
  must_quote?: string[];
  must_not?: string[];
  must_equal?: string;
  json_valid?: boolean;
  json_path_equals?: Record<string, unknown>;
  json_strings_in?: { path: string; within_var: string; allow_empty?: boolean }[];
  json_kinds_valid?: boolean;
  /** A name, or `{ name, after }` for the order-aware form. */
  tool_called?: (string | { name: string; after: string })[];
  tool_not_called?: string[];
  tool_args_valid?: boolean;
  /** Most tool calls one run may make. Exceeding it, or spending every step, fails. */
  tool_budget?: number;
  gates?: string[];
}

/** One tool call as the driver recorded it. `args` is null when the model sent non-JSON. */
export interface ToolCall {
  name: string;
  args: unknown;
  /** What the tool handed back, which the verbatim-quote gate treats as readable text. */
  result?: string;
}

/** What both drivers return: the fixture-backed loop and the MCP session. */
export interface ToolTranscript {
  calls: ToolCall[];
  finalText: string;
  outOfSteps: boolean;
  schemas?: Record<string, { safeParse: (value: unknown) => { success: boolean } }>;
}
export declare function runChecks(
  checks: CaseChecks,
  output: string,
  vars?: Record<string, string>,
  transcript?: ToolTranscript | null,
): CheckResult[];
/** Transcript checks. `transcript` null means the case ran no tool loop: every check abstains. */
export declare function runToolChecks(
  checks: CaseChecks,
  transcript: ToolTranscript | null,
): CheckResult[];
export declare function isGate(id: string, checks: CaseChecks): boolean;
