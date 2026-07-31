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
  | "glossary"
  | "glossaryConfirm"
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
  glossary: "A Contributor creates glossary terms — ask an Owner for the role.",
  glossaryConfirm: "A Steward confirms glossary terms — ask an Owner for the role.",
  interview: "A Contributor runs interviews — ask an Owner for the role.",
  members: "A Steward manages members below their own rank — ask an Owner for the role.",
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

/**
 * The six global "New …" actions (Topbar's `+ New` menu and the command
 * palette's Actions group), and the capability each one costs. Both surfaces
 * are organisms (src/ui/organisms) that must not import `Gates`/`Capability`
 * themselves (the architecture guardrail runs the other way: a route may
 * import a template, a template may not be imported by an organism) — so the
 * two templates that DO sit above them (WorkspaceShell, CommandPaletteHost)
 * import this map, turn it into a plain `Record<key, string | undefined>`
 * reasons object, and pass THAT down as data.
 */
export const NEW_ACTION_CAPABILITY = {
  proposal: "stage",
  entity: "stage",
  relationship: "stage",
  type: "shape",
  rule: "shape",
  term: "glossary",
} as const satisfies Record<string, Capability>;

export type NewActionKey = keyof typeof NEW_ACTION_CAPABILITY;

/** `gates` → one reason string per New-menu action, `undefined` where allowed. */
export function newActionReasons(gates: Gates): Record<NewActionKey, string | undefined> {
  return Object.fromEntries(
    (Object.keys(NEW_ACTION_CAPABILITY) as NewActionKey[]).map((key) => [
      key,
      gates[NEW_ACTION_CAPABILITY[key]],
    ]),
  ) as Record<NewActionKey, string | undefined>;
}
