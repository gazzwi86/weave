import type { CheckResult } from "./checks.mjs";

export declare function guardVerdict(query: string): { ok: boolean; detail?: string };
export declare function fixtureStore(ttlPath: string): Promise<unknown>;
export declare function runSparqlCheck(
  spec: {
    fixture: string;
    guard?: true | "reject";
    expect?:
      | { ask: boolean }
      | { empty: true }
      | { non_empty: true }
      | { bindings: Record<string, string>[] };
  },
  query: string,
  ttlPath: string,
): Promise<CheckResult[]>;
