/**
 * The permission gate, POLICY side — the capability names and the sentence each
 * one shows. It lives under \@ui/templates rather than \@ui/atoms because the
 * containers in src/app must build a `Gates` object and the architecture
 * guardrail (eslint.config.mjs) lets a route import templates and nothing
 * smaller. The rendering half is \@ui/atoms/PermissionNote.
 */

/* Re-exported so a route container (src/app/(workspace)/useGates.ts) can read
 * the connect-key state without importing a molecule directly — the same
 * architecture guardrail every AI-surface template already routes around. */
export { aiConfigured } from "@ui/molecules/connect-key/ConnectKeyNotice";

/** The capabilities the interface gates on — the write rows of the role matrix. */
export type Capability =
  | "stage"
  | "merge"
  | "publish"
  | "shape"
  | "wiki"
  | "glossary"
  | "interview"
  | "members"
  | "workspace"
  | "models"
  | "types"
  // ponytail: no role in the current rank blocks a read (MIN_RANK grants
  // graph:read at Reader), so GATE_REASONS.ask never renders today. It exists
  // so `Gates["ask"]` typechecks the same way every other capability does —
  // delete the ponytail comment the day a role tier restricts asking.
  | "ask";

/**
 * Why the current role cannot do each thing. A key present means BLOCKED and
 * carries the sentence to show; a key absent means allowed. Absent-is-allowed
 * (rather than a boolean per capability) keeps every existing story and test
 * that omits the prop rendering exactly as before.
 */
export type Gates = Partial<Record<Capability, string>>;

/**
 * The sentences. Each names the role that CAN do it — "permission denied" tells
 * someone they are stuck; "a Steward merges proposals" tells them who to ask.
 */
export const GATE_REASONS: Record<Capability, string> = {
  stage: "A Contributor stages changes on a proposal — ask an Owner for the role.",
  merge: "A Steward merges proposals — ask an Owner for the role.",
  publish: "A Steward publishes a version — ask an Owner for the role.",
  shape: "A Steward edits SHACL shapes — ask an Owner for the role.",
  wiki: "A Contributor edits the wiki — ask an Owner for the role.",
  glossary: "A Contributor creates glossary terms — ask an Owner for the role.",
  interview: "A Contributor runs interviews — ask an Owner for the role.",
  members: "An Owner manages members and their roles.",
  workspace: "An Owner edits workspace identity — ask an Owner for the role.",
  models: "An Owner manages provider keys — ask an Owner for the role.",
  types: "A Steward creates and extends types — ask an Owner for the role.",
  ask: "Every signed-in role can ask — ask an Owner if this reason ever shows.",
};

/**
 * The AI precondition, as a Gates reason (elicitation 2026-07-31, .SPEC.md §7's
 * connect-key state joins the existing gate mechanism rather than inventing a
 * second one). Unlike GATE_REASONS above, this sentence names the ACTION that
 * unblocks it — "ask an Owner for the role" fits a role gate, but no one can
 * grant a role that fixes a missing key.
 */
export const NO_KEY_REASON = "This needs a model key — connect one in Settings → Models.";

/**
 * Merges the workspace-wide "no model key" precondition into a role-derived
 * `Gates` object, for one AI-only capability at a time.
 *
 * THE ROLE REASON WINS. If the role already blocks the capability, connecting a
 * key would not unblock it, so leading with the key sentence is a false lead —
 * the key reason only fills a capability the role gate left open.
 *
 * OPEN WHILE UNKNOWN, same rule `useGates.ts` documents for the role:
 * `keyMissing === undefined` means the `/api/v1/models-config` fetch has not
 * resolved yet, so nothing is added. A control must not flicker gated → live
 * on first paint.
 */
export function withKeyGate(
  gates: Gates,
  capability: Capability,
  keyMissing: boolean | undefined,
): Gates {
  if (keyMissing !== true || gates[capability] !== undefined) return gates;
  return { ...gates, [capability]: NO_KEY_REASON };
}
