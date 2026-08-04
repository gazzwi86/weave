import type { Statement } from "@/lib/schemas/governance";

/**
 * Derivations for Import's Documents tab — doc-card counts and the wiki path
 * a governance document lives at (W2: governance documents ARE typed wiki
 * pages). Moved from governance/governanceDerive.ts when Governance was
 * deleted (Phase 3a). `EntityRef`/`GovDocument` stayed on
 * ui/templates/axioms/axiomsDerive.ts — this file's consumers import those
 * from there.
 */

/** Re-exported for existing consumers — the schema now owns the alias. */
export type { GovDocument } from "@/lib/schemas/governance";

export interface DocStats {
  statements: number;
  compiled: number;
  recorded: number;
}

/** Per-document counts, derived from the statements list (never stored). */
export function docStats(docName: string, statements: readonly Statement[]): DocStats {
  const items = statements.filter((s) => s.document === docName);
  const compiled = items.filter((s) => s.shape !== null).length;
  return { statements: items.length, compiled, recorded: items.length - compiled };
}

/** Governance documents ARE typed wiki pages (W2): doc name → wiki path. */
export function wikiPathForDoc(name: string): string {
  return `governance/${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
}
