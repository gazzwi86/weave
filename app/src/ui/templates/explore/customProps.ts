import type { CustomPropertyDef } from "./types";

/** Human-readable rendering of a stored custom-property value. */
export function formatPropertyValue(def: CustomPropertyDef, raw: string): string {
  if (def.kind === "boolean") return raw === "true" ? "Yes" : "No";
  return raw;
}

/**
 * Display rows for an entity's custom properties: each defined property that
 * has a stored value, as `[label, formatted value]`. Shared by the Explore and
 * Entities inspectors so custom props render identically on both surfaces.
 */
export function customPropertyRows(
  defs: readonly CustomPropertyDef[] | undefined,
  values: Readonly<Record<string, string | undefined>> | undefined,
): [string, string][] {
  if (defs === undefined || values === undefined) return [];
  const rows: [string, string][] = [];
  for (const def of defs) {
    const raw = values[def.key];
    if (raw !== undefined && raw !== "")
      rows.push([def.label, formatPropertyValue(def, raw)]);
  }
  return rows;
}
