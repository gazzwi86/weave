/**
 * THE ROLE MATRIX (.SPEC.md §2 "RBAC", decided 2026-07-28 — reverses the former
 * "no bespoke RBAC role matrix" non-goal).
 *
 * | capability                                      | Owner | Steward | Contributor | Reader |
 * | ----------------------------------------------- | ----- | ------- | ----------- | ------ |
 * | read graph, wiki, governance, audit, activity    |  yes  |   yes   |     yes     |  yes   |
 * | stage changes (incl. wiki), interviews, glossary |  yes  |   yes   |     yes     |  no    |
 * | merge proposals, publish, edit shapes, confirm term|yes  |   yes   |     no      |  no    |
 * | manage members/roles below own rank, model keys, integrations | yes (unrestricted) | yes (reader/contributor only) | no | no |
 *
 * Wiki edits are not a separate resource: a wiki page is a staged proposal change
 * like any other (confirmed end-to-end via wiki/page.tsx → POST .../changes), so
 * `wiki:edit` was deleted (THE LAW) and replaced by `graph:stage` everywhere it was
 * used. Member management is the one row above that is NOT a single `rank >= N` line
 * — see `canManageMember`, below, and CEILING.
 *
 * NO NEW DEPENDENCY. `createAccessControl` is Better Auth's own (it ships the same
 * primitive the admin and organization plugins use), and `defaultStatements` below is
 * the organization plugin's own statement set, spread in rather than replaced — so
 * `member:update`, `invitation:create` and friends keep meaning what the plugin's own
 * endpoints mean, and only the Weave-specific resources are added.
 *
 * HOW BETTER AUTH'S `role` COLUMN ACCOMMODATES FOUR CUSTOM ROLES. `member.role`
 * (migrations/0002_auth.sql) is a plain TEXT column — owner/admin/member are defaults,
 * not a constraint — and the plugin reads it as a COMMA-SEPARATED LIST
 * (`hasPermissionFn` does `input.role.split(",")`). So the bootstrap rule "the first
 * user is Owner AND Steward" is literally the string `"owner,steward"` in one column,
 * with no schema change and no second table; `can()` below splits it exactly the way
 * the plugin does. Passing `{ ac, roles }` to `organization()` in ./index.ts makes the
 * plugin's OWN member endpoints agree with this file, so there is one matrix and not two.
 *
 * ponytail: THE MATRIX IS A RANK (decided 2026-07-29). The table above is a strict
 * hierarchy — Owner ⊇ Steward ⊇ Contributor ⊇ Reader — so every rule in it is
 * expressible as `rank >= N`, and it is written that way below: one integer per role,
 * one integer per capability, and `roles` for the plugin DERIVED from the two rather
 * than hand-listed a second time.
 *
 * CEILING, precisely: every rule is currently expressible as `"rank >= N"`. The first
 * NON-HIERARCHICAL principal breaks that, and it is already scheduled — P5's MCP agent
 * role, which may stage proposals (contributor-ish) yet must never read interview
 * transcripts (below reader). That does not sit on a line at any rank. A second symptom
 * of the same collapse: `"owner,steward"` is now vestigial, because max(3, 2) = 3 —
 * the comma-split survives only because the column already holds that value.
 *
 * UPGRADE PATH: restore a capability matrix — `ac.newRole({...})` per role, as this file
 * held until 2026-07-29 (git). The table-driven test in ./access.test.ts is the spec to
 * restore it against: its `MATRIX` is hand-written from .SPEC.md §2 and NOT derived from
 * this file, so it keeps meaning exactly what the roles mean after the rank is gone.
 */
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

/** Resources and the actions each one has. `as const` or the types below collapse to string. */
export const statement = {
  ...defaultStatements,
  graph: ["read", "stage", "merge", "publish"],
  glossary: ["read", "create", "confirm"],
  interview: ["read", "run"],
  governance: ["read", "shape"],
  audit: ["read"],
  settings: ["read", "manage"],
} as const;

export const ac = createAccessControl(statement);

/** `"graph:merge"`, `"member:update"`, … — every legal (resource, action) pair. */
export type Permission = {
  [R in keyof typeof statement]: `${R & string}:${(typeof statement)[R][number]}`;
}[keyof typeof statement];

/* -- the rank ---------------------------------------------------------------- */

/**
 * The ladder, as the table above reads left to right. Values are ordinal only — the
 * gaps mean nothing and nothing arithmetic is done with them beyond `>=`.
 */
const RANK = { reader: 0, contributor: 1, steward: 2, owner: 3 } as const;

/**
 * The lowest rank that carries each capability — one row of the table above per block.
 * A capability NOT listed here needs Owner, which is the fail-closed direction and is
 * what covers `defaultStatements` (organization/member/invitation/team/ac): every one
 * of those is the Owner row, and a statement Better Auth adds in a future release lands
 * on Owner rather than silently widening Reader.
 */
const MIN_RANK: Partial<Record<Permission, number>> = {
  "graph:read": RANK.reader,
  "glossary:read": RANK.reader,
  "interview:read": RANK.reader,
  "governance:read": RANK.reader,
  "audit:read": RANK.reader,
  "settings:read": RANK.reader,

  "graph:stage": RANK.contributor,
  "glossary:create": RANK.contributor,
  "interview:run": RANK.contributor,

  "graph:merge": RANK.steward,
  "graph:publish": RANK.steward,
  "governance:shape": RANK.steward,
  "glossary:confirm": RANK.steward,
  // A Steward may reach these routes at all (base gate) — WHICH targets/roles they
  // may actually act on is a second, target-aware check `canManageMember` makes
  // below, because "below my own rank" cannot be expressed as a single MIN_RANK
  // integer (see CEILING, above).
  "member:update": RANK.steward,
  "invitation:create": RANK.steward,
  // settings:manage and every remaining defaultStatement fall through to Owner.
};

/** Same table, indexable by an arbitrary stored string. */
const RANKS: Record<string, number | undefined> = RANK;

/** Every role name, for the table-driven test and for validating a stored value. */
export const ROLE_NAMES = Object.keys(RANK);

/** `role` may be `null`, an unknown name, or the comma-separated list `member.role`
 * really holds — the highest rank in the list wins. Shared by `can()` and
 * `canManageMember()` so both parse a stored role string identically. */
function rankOf(role: string | null): number {
  if (role === null) return -1;
  return role
    .split(",")
    .map((name) => RANKS[name.trim()] ?? -1)
    .reduce((a, b) => Math.max(a, b), -1);
}

/**
 * PURE, AND CLIENT-SAFE — no database, no session, no Better Auth import on this path.
 * The UI imports it to decide what to render; `requirePermission` (lib/api/handler.ts)
 * calls the same function on the same values, so the screen and the server cannot
 * disagree about what a role carries.
 *
 * `role` is one name, or the comma-separated list `member.role` really holds. The
 * highest rank in the list wins, which is how `"owner,steward"` is both — vestigial
 * under a rank (see the header), kept because the column already holds that value.
 */
export function can(role: string | null, permission: Permission): boolean {
  if (role === null) return false;
  return rankOf(role) >= (MIN_RANK[permission] ?? RANK.owner);
}

/**
 * TARGET-AWARE, where `can()` is not (see CEILING, above). `member:update` and
 * `invitation:create` now open at Steward rank, but a Steward may only touch a
 * member/invite who sits STRICTLY BELOW their own rank — never a peer Steward, never
 * an Owner, and never grant a role at or above their own. An Owner is unrestricted.
 *
 * Pass every role this call would touch as `targetRoles`: the member's CURRENT role
 * and the role being granted for a PATCH (both must clear the bar), or just the
 * requested role alone for an invite (there is no current role yet).
 */
export function canManageMember(
  actorRole: string | null,
  ...targetRoles: (string | null)[]
): boolean {
  const actorRank = rankOf(actorRole);
  if (actorRank >= RANK.owner) return true;
  return targetRoles.every((role) => rankOf(role) < actorRank);
}

/**
 * The plugin's view of the same rank — `organization({ ac, roles })` in ./index.ts, so
 * Better Auth's own member endpoints answer exactly what `can()` answers. DERIVED, not
 * a second hand-written copy: that is the whole point of collapsing the matrix.
 */
const roleFor = (name: keyof typeof RANK) =>
  ac.newRole(
    Object.fromEntries(
      Object.entries(statement).map(([resource, actions]) => [
        resource,
        actions.filter((action) => can(name, `${resource}:${action}` as Permission)),
      ]),
    ),
  );

export const roles = {
  owner: roleFor("owner"),
  steward: roleFor("steward"),
  contributor: roleFor("contributor"),
  reader: roleFor("reader"),
};

/* -- route → permission ------------------------------------------------------ */

/**
 * WHAT EACH MUTATION COSTS. `requirePermission` (src/lib/api/handler.ts) reads this
 * table on every request, from inside `withChaos` — the one wrapper every /api/v1 route
 * passes through — so a permission is never a line a route handler can forget to write.
 *
 * FAIL-CLOSED. A mutating method with no row here is DENIED, not allowed: adding a route
 * and forgetting this table costs a 403 in development, which is loud, rather than an
 * open endpoint in production, which is silent. `access.test.ts` walks src/app/api/v1
 * and fails if any exported non-GET handler is unmapped, so the loud version is a test
 * failure and not a bug report.
 *
 * Reads are ungated on purpose: every role in the table reads everything, so a check on
 * GET would be a database round trip that can only ever say yes.
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const ROUTE_PERMISSIONS: { method: string; path: RegExp; permission: Permission }[] = [
  { method: "POST", path: /^\/api\/v1\/glossary\/terms$/, permission: "glossary:create" },
  // Editing/deleting a term costs what drafting one costs — same contributor tier.
  {
    method: "PATCH",
    path: /^\/api\/v1\/glossary\/terms\/[^/]+$/,
    permission: "glossary:create",
  },
  {
    method: "DELETE",
    path: /^\/api\/v1\/glossary\/terms\/[^/]+$/,
    permission: "glossary:create",
  },
  // Confirming is the human sign-off on what a Contributor or the AI drafted — the
  // same "sign-off costs more than the draft" shape as graph:merge sitting above
  // graph:stage, so this is Steward-and-up, not the Contributor tier that drafts.
  {
    method: "PATCH",
    path: /^\/api\/v1\/glossary\/terms\/[^/]+\/confirm$/,
    permission: "glossary:confirm",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/proposals$/,
    permission: "graph:stage",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/proposals\/[^/]+\/changes$/,
    permission: "graph:stage",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/proposals\/[^/]+\/merge$/,
    permission: "graph:merge",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/versions$/,
    permission: "graph:publish",
  },
  // A SPARQL query is a POST because it carries a body, not because it writes: the route
  // rejects every update form before the store sees it (§7 read-only SPARQL path).
  { method: "POST", path: /^\/api\/v1\/query$/, permission: "graph:read" },
  // Ask generates a query and runs it on the same read-only path — a read with a body.
  { method: "POST", path: /^\/api\/v1\/ask$/, permission: "graph:read" },
  // Model keys are workspace administration — the Owner row of the matrix.
  {
    method: "POST",
    path: /^\/api\/v1\/models-config\/key$/,
    permission: "settings:manage",
  },
  // Testing a key before it is saved costs what saving it costs — it is still
  // Owner-only administration, it just does not persist anything.
  {
    method: "POST",
    path: /^\/api\/v1\/models-config\/test$/,
    permission: "settings:manage",
  },
  // The tier pickers route runs to models — the same Owner-only administration
  // tier as the keys that make those models reachable.
  {
    method: "POST",
    path: /^\/api\/v1\/models-config\/tiers$/,
    permission: "settings:manage",
  },
  // What the workspace may SPEND, and what each model costs — the same Owner-only
  // administration as the keys; spending policy is not a reader's to change.
  {
    method: "POST",
    path: /^\/api\/v1\/models-config\/budget$/,
    permission: "settings:manage",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/models-config\/prices$/,
    permission: "settings:manage",
  },
  // Workspace identity (name/description) — same Owner-only tier as model
  // keys and integrations (.SPEC.md §2's "manage members and roles, model keys,
  // integrations" row).
  {
    method: "PATCH",
    path: /^\/api\/v1\/settings\/workspace$/,
    permission: "settings:manage",
  },
  // Notification preferences are self-service (every member manages their OWN),
  // so this costs the read-tier permission every role holds, not settings:manage
  // — mirroring how POST/DELETE /api/v1/agent-tokens gate a member's own resource.
  {
    method: "PATCH",
    path: /^\/api\/v1\/settings\/notification-preferences$/,
    permission: "settings:read",
  },
  // The organization plugin's own `member:update`, deliberately — changing who someone
  // is in this workspace is the same act whether it arrives here or at
  // /api/auth/organization/update-member-role.
  { method: "PATCH", path: /^\/api\/v1\/members\/[^/]+$/, permission: "member:update" },
  // Same reasoning, `invitation:create`/`invitation:cancel` — the plugin's own
  // resource, so an invite costs what member:update costs: the Owner row.
  {
    method: "POST",
    path: /^\/api\/v1\/members\/invite$/,
    permission: "invitation:create",
  },
  {
    method: "DELETE",
    path: /^\/api\/v1\/members\/invitations\/[^/]+$/,
    permission: "invitation:cancel",
  },
  // Uploading a document only ever produces a *staged* proposal — same cost as
  // POST .../changes.
  { method: "POST", path: /^\/api\/v1\/ingest\/documents$/, permission: "graph:stage" },
  // Importing a Turtle/OWL file, same reasoning: it only ever produces a staged
  // proposal (axioms-and-reasoner.md §19.11, Phase 8) — never a direct graph write.
  { method: "POST", path: /^\/api\/v1\/import\/rdf$/, permission: "graph:stage" },
  // Accepting/rejecting one AI-derived change is the human gate in front of merge, so
  // it costs what merging costs.
  {
    method: "PATCH",
    path: /^\/api\/v1\/proposals\/[^/]+\/changes\/[^/]+$/,
    permission: "graph:merge",
  },
  // Minting/revoking an agent token is each member managing their OWN tokens (the
  // token mirrors *their* role, §2) — not an admin action.
  { method: "POST", path: /^\/api\/v1\/agent-tokens$/, permission: "graph:read" },
  {
    method: "DELETE",
    path: /^\/api\/v1\/agent-tokens\/[^/]+$/,
    permission: "graph:read",
  },
  // Insights advises what to change next, so it costs what changing costs: whoever may
  // stage a proposal may ask for advice and promote a card into one.
  { method: "POST", path: /^\/api\/v1\/insights$/, permission: "graph:stage" },
  // Running a derivation writes `derived_fact` rows and, for a main-graph run,
  // `urn:weave:graph:derived` quads — the same cost as staging a proposal.
  {
    method: "POST",
    path: /^\/api\/v1\/derivations\/runs$/,
    permission: "graph:stage",
  },
  // Excluding a fact and applying a batch are governance decisions — the
  // same rank as writing a policy (decision 3: "review by rule, not by
  // fact"), one step above merely running the reasoner.
  {
    method: "POST",
    path: /^\/api\/v1\/derivations\/runs\/[^/]+\/exclusions$/,
    permission: "governance:shape",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/derivations\/runs\/[^/]+\/apply$/,
    permission: "governance:shape",
  },
  // Marking a notification read is a member managing their OWN inbox state —
  // same seat as minting an agent token, not an admin action.
  {
    method: "PATCH",
    path: /^\/api\/v1\/notifications\/[^/]+$/,
    permission: "graph:read",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/notifications\/read-all$/,
    permission: "graph:read",
  },
  // Drafting a shape writes nothing, but only the seats that may commit a rule
  // should be able to spend a model call drafting one.
  {
    method: "POST",
    path: /^\/api\/v1\/governance\/rule-draft$/,
    permission: "governance:shape",
  },
  // Committing/retiring a shape writes RDF + an `axiom` row — the same seat
  // drafting one already costs.
  {
    method: "POST",
    path: /^\/api\/v1\/governance\/rule$/,
    permission: "governance:shape",
  },
  {
    method: "DELETE",
    path: /^\/api\/v1\/governance\/rule\/[^/]+$/,
    permission: "governance:shape",
  },
  // A statement is "an extraction hint", not a shape edit (GovernanceTemplate's own
  // `onNew` comment) — Contributor-and-up, the same seat as staging any other change.
  {
    method: "POST",
    path: /^\/api\/v1\/governance\/statement$/,
    permission: "graph:stage",
  },
  {
    method: "PATCH",
    path: /^\/api\/v1\/governance\/statement\/[^/]+$/,
    permission: "graph:stage",
  },
  {
    method: "DELETE",
    path: /^\/api\/v1\/governance\/statement\/[^/]+$/,
    permission: "graph:stage",
  },
  // Drift is the Steward watching the model's own rot — same seat as shape edits.
  { method: "POST", path: /^\/api\/v1\/drift\/runs$/, permission: "governance:shape" },
  {
    method: "PATCH",
    path: /^\/api\/v1\/drift\/findings\/[^/]+$/,
    permission: "governance:shape",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/interviews\/sessions$/,
    permission: "interview:run",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/interviews\/sessions\/[^/]+\/utterances$/,
    permission: "interview:run",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/interviews\/sessions\/[^/]+\/claims\/[^/]+$/,
    permission: "interview:run",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/interviews\/sessions\/[^/]+\/finish$/,
    permission: "interview:run",
  },
  // A type is TBox content, staged on the auto-attach proposal like everything else
  // (decision 7B) rather than written straight to the graph. Same tier as a SHACL
  // shape edit: once merged it's binding on the published graph, §2's Steward row.
  { method: "POST", path: /^\/api\/v1\/types$/, permission: "governance:shape" },
  {
    method: "PATCH",
    path: /^\/api\/v1\/types\/[^/]+$/,
    permission: "governance:shape",
  },
  {
    method: "DELETE",
    path: /^\/api\/v1\/types\/[^/]+$/,
    permission: "governance:shape",
  },
  // Running a competency question is a read of the current model, the same
  // cost as any other query (axioms-and-reasoner.md §19.6 task 4).
  {
    method: "POST",
    path: /^\/api\/v1\/competency-questions\/run$/,
    permission: "graph:read",
  },
  // Saving/editing/deleting a question stages model content — the same tier as
  // any other staged change (§19.6 G2 addition: questions are editable).
  {
    method: "POST",
    path: /^\/api\/v1\/competency-questions$/,
    permission: "graph:stage",
  },
  {
    method: "PATCH",
    path: /^\/api\/v1\/competency-questions\/[^/]+$/,
    permission: "graph:stage",
  },
  {
    method: "DELETE",
    path: /^\/api\/v1\/competency-questions\/[^/]+$/,
    permission: "graph:stage",
  },
];

/**
 * `null` → nothing to check (a safe method). `"unmapped"` → a mutation this table does
 * not describe, which is denied.
 */
export function routePermission(
  method: string,
  pathname: string,
): Permission | "unmapped" | null {
  if (SAFE_METHODS.has(method.toUpperCase())) return null;
  const match = ROUTE_PERMISSIONS.find(
    (r) => r.method === method.toUpperCase() && r.path.test(pathname),
  );
  return match?.permission ?? "unmapped";
}
