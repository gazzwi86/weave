export interface CheckResult {
  id: string;
  pass: boolean;
  detail?: string;
}
export interface CaseChecks {
  must_quote?: string[];
  must_not?: string[];
  json_valid?: boolean;
  json_path_equals?: Record<string, unknown>;
  json_strings_in?: { path: string; within_var: string }[];
  gates?: string[];
}
export declare function runChecks(
  checks: CaseChecks,
  output: string,
  vars?: Record<string, string>,
): CheckResult[];
export declare function isGate(id: string, checks: CaseChecks): boolean;
