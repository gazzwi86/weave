/**
 * The permission gate, POLICY side — the capability names and the sentence each
 * one shows. It lives under \@ui/templates rather than \@ui/atoms because the
 * containers in src/app must build a `Gates` object and the architecture
 * guardrail (eslint.config.mjs) lets a route import templates and nothing
 * smaller. The rendering half is \@ui/atoms/PermissionNote.
 */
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
  | "types";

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
  types: "A Steward creates and extends types — ask an Owner for the role.",
};
