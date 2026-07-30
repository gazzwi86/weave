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
  gates?: string[];
}
export declare function runChecks(
  checks: CaseChecks,
  output: string,
  vars?: Record<string, string>,
): CheckResult[];
export declare function isGate(id: string, checks: CaseChecks): boolean;
