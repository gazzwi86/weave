import type { PublishedVersion } from "@ui/organisms/version-timeline/VersionTimeline";

import type { Proposal, ProposalsResponse, TripleDiff } from "@/lib/schemas/proposals";

/** Re-exported for existing consumers — the schema now owns the alias. */
export type { TripleDiff } from "@/lib/schemas/proposals";

/**
 * Derivations for the Versions & changes page — every displayed number/line is
 * computed from the BFF slice (binding data-integrity rule), shared by the
 * route container and the template stories.
 */

export interface DiffCounts {
  adds: number;
  dels: number;
}

/** Added/removed triple counts across a diff's subject groups. */
export function diffCounts(diff: TripleDiff): DiffCounts {
  let adds = 0;
  let dels = 0;
  for (const group of diff.groups) {
    for (const triple of group.triples) {
      if (triple.op === "add") adds += 1;
      else dels += 1;
    }
  }
  return { adds, dels };
}

/** Short subject name from an IRI — "bellbird:task/accrue-loyalty-points" → "accrue loyalty points". */
export function subjectName(subject: string): string {
  const slug = subject.split("/").pop() ?? subject;
  return slug.replaceAll("-", " ");
}

/**
 * Release-note line for a published version. A version minted by
 * `POST /api/v1/versions` carries its own `releaseNote` (the publish drawer's
 * required field) — seeded versions have none and fall back to the authored
 * triple diff, migrations/0018_publish.sql's ponytail note on why the two differ.
 */
export function versionNote(
  versionId: string,
  tripleDiffs: Readonly<Record<string, TripleDiff>>,
  releaseNote?: string,
): string {
  if (releaseNote !== undefined && releaseNote !== "") return releaseNote;
  const diff = tripleDiffs[versionId] as TripleDiff | undefined;
  if (diff === undefined) return "Published version — no diff recorded.";
  const { adds, dels } = diffCounts(diff);
  const subjects = diff.groups.map((g) => subjectName(g.subject)).join(", ");
  const removed = dels > 0 ? ` −${String(dels)}` : "";
  return `${String(adds + dels)} triple changes (+${String(adds)}${removed}) across ${String(
    diff.groups.length,
  )} entities — ${subjects}.`;
}

/**
 * Timeline rows for `VersionTimeline`: notes derived from the diffs, `diffVs`
 * from array order (each version diffs against the next-older one), the
 * frozen compliance snapshot on the latest.
 */
export function timelineVersions(
  versions: ProposalsResponse["versions"],
  tripleDiffs: Readonly<Record<string, TripleDiff>>,
  warningCount: number,
): PublishedVersion[] {
  return versions.map((v, i) => {
    const older = versions[i + 1] as (typeof versions)[number] | undefined;
    return {
      id: v.id,
      publishedAt: v.publishedAt,
      by: v.by,
      latest: v.current,
      notes: versionNote(v.id, tripleDiffs, v.releaseNote),
      diffVs: older?.id,
      compliance: v.current
        ? [
            `Rules pass (SHACL) · ${String(warningCount)} warnings`,
            "OWL consistent",
            "Provenance recorded",
          ]
        : undefined,
    };
  });
}

/** "v14" → "v15". */
export function nextVersionId(currentVersion: string): string {
  const n = Number.parseInt(currentVersion.replace(/^v/, ""), 10);
  return Number.isNaN(n) ? "next" : `v${String(n + 1)}`;
}

/** Unique change kinds across the slice — the stage-a-change form's options. */
export function changeKinds(proposals: readonly Proposal[]): string[] {
  const kinds = new Set<string>();
  for (const p of proposals) for (const c of p.changes) kinds.add(c.kind);
  return [...kinds].sort((a, b) => a.localeCompare(b));
}
