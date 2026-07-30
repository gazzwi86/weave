---
type: Standard
title: RBAC & Multi-Tenancy
description: "Role-based access control as a single rank (Owner/Steward/Contributor/Reader) built on Better Auth's organization plugin, single-tenant-per-deployment isolation, and service-principal identity conventions."
tags: [standards, rbac, multi-tenancy, security]
timestamp: 2026-07-30T00:00:00Z
resource: docs/standards/rbac-multi-tenancy.md
---

# RBAC & Multi-Tenancy Standards

Authorization is **role-based access control, enforced in code** (decided 2026-07-28,
reversing the earlier "no bespoke RBAC" non-goal recorded in `.SPEC.md` §2, and
collapsed from a capability matrix to a single rank per role on 2026-07-29 — see "The
rank" below). It is built on **Better Auth's organization plugin**: an organization is a workspace (a
team), and membership + role within that organization is the authorization boundary.
Roles are implemented with Better Auth's own `createAccessControl` and the organization
plugin's access statements — **no new dependency**. Every route and store method shares
this one model. These rules gate generated code: a route or store method that does not
enforce them is a defect.

**Deployment model: one tenant per deployment.** Each customer runs their own instance
(container + Postgres database). There is no shared database serving multiple customers, and
no cross-customer data ever lives in the same rows. Within a single customer's deployment,
Better Auth organizations model _that customer's own_ teams/workspaces — this is
intra-customer multi-tenancy (workspaces), not multi-customer SaaS tenancy.

A **hosted, multi-customer-per-database** deployment model (with per-tenant graph isolation via
SPARQL query rewriting or a dedicated store per customer) is an explicit **future/backlog**
concern, not part of the current architecture. Do not build query-rewriting tenant isolation
now; design the authorization boundary so it can be extended to that model later without a
rewrite (i.e., always resolve "which organization" explicitly rather than assuming a single
global scope).

## Authorization model

**MACHINE-ENFORCED** (`pnpm test:unit`) in part — `src/lib/auth/access.test.ts` walks every exported non-GET handler under `src/app/api/v1` and fails if it is unmapped in `ROUTE_PERMISSIONS` (fail-closed), and role-expectation tests pin the rank table. The prose decisions here are **ADVISORY**. Accuracy note: the live mechanism is `withChaos` + `routePermission` (`src/lib/auth/access.ts`), not the `requireCapability` sketch shown below.

### The rank (decided 2026-07-29, collapses the 2026-07-28 matrix)

The four roles are a **strict ladder** — `Owner ⊇ Steward ⊇ Contributor ⊇ Reader` — so
every capability in the matrix below turned out to be expressible as "role rank ≥ N".
The matrix collapsed to a single integer per role:

| Role        | Rank |
| ----------- | ---- |
| Reader      | 0    |
| Contributor | 1    |
| Steward     | 2    |
| Owner       | 3    |

| Capability                                                               | Minimum rank    |
| ------------------------------------------------------------------------ | --------------- |
| Read graph, wiki, governance, audit, activity                            | Reader (0)      |
| Stage proposal changes, edit wiki, run interviews, create glossary terms | Contributor (1) |
| Merge proposals, publish versions, edit SHACL shapes                     | Steward (2)     |
| Manage members and roles, model keys, integrations                       | Owner (3)       |
| Change a member's role                                                   | Owner (3)       |

A check is `member.rank >= requiredRank` everywhere. This is the whole authorization
surface; nothing beyond it is implemented or implied.

**One exception the rank cannot express.** The last-Owner-cannot-be-demoted rule is a
_state invariant_ ("is this the only remaining Owner"), not a rank threshold — no value
of N makes `rank >= N` encode "and not the last one of you". It is enforced as a
separate check alongside the rank comparison, not folded into it. This is the first
crack in the single-rank story, and it is being recorded rather than hidden, because it
previews exactly the kind of rule the rank cannot hold.

**The decision, and the reasoning on both sides.** The user chose the rank knowingly,
over a recommendation to keep the four-capability matrix. Record both arguments, because
the tension is real:

- **For the rank:** every rule the matrix expressed today reduces losslessly to a
  threshold on one integer. A matrix is the more general structure, but a more general
  structure that never diverges from a simpler one over its whole current ruleset is
  unearned complexity — one comparison operator beats a lookup table with four identical
  answers down every row it actually has.
- **Against the rank:** it holds only as long as every principal sits on the ladder. The
  first non-hierarchical principal breaks it, and that principal is foreseeable, not
  hypothetical: P5's MCP agent, which may need to stage proposals (a Contributor-shaped
  capability) but must **never** read interview transcripts (a Reader-shaped capability
  it should not automatically get just because Reader sits below it on the ladder). A
  principal whose permissions don't nest cannot be represented by "rank ≥ N" at all.

**The upgrade path.** When that principal arrives (see "No Agent role yet" below),
restore a capability matrix — rows are capabilities, columns are principals, cells are
yes/no — checked against the hand-written role-expectation tests this standard's
checklist already requires. Those tests were written against _behaviour_ ("a Contributor
may stage, may not merge"), not against the rank's internal representation, so they keep
working as the acceptance bar through the rank-to-matrix upgrade.

**The Steward is the ontology owner.** `docs/risks.md` item 15 (pre-P5 council) found
this role missing entirely: reviewers with no modelling background were adjudicating
triple diffs with nobody named as accountable for the review queue. §3's two-tier
claim — "no expert needed to **contribute**, expertise required to **approve**" — only
holds if someone actually staffs the approving half; Steward is that named seat.

**Merge is Steward and Owner only.** Publish and SHACL-shape edits sit at the same
level as merge — the moment a change becomes binding on the published graph is the
moment it needs the model-owner role, not the moment it's authored. The Owner retains
merge alongside the Steward (rather than merge being Steward-exclusive) so a deployment
is never locked out of its own ceremony if the Steward leaves.

**Bootstrap.** The first user to sign up in a deployment becomes **Owner, and nothing
else**; everyone after them lands Reader until an Owner promotes them. A deployment is
never ownerless.

Owner alone rather than Owner-and-Steward, which it granted until 2026-07-30: the roles
are a rank, so `max(owner, steward)` is `owner` and the pair carried no extra capability.
What it did carry was a `member.role` value the product's own role vocabulary does not
accept, so editing the founder through the Members screen silently dropped the steward
half and no request could put it back. A grant the API cannot express is a trap, not a
grant.

These roles map onto Better Auth's organization plugin via `createAccessControl` and
the plugin's access statements — the app's own role vocabulary (Owner/Steward/
Contributor/Reader) is defined as access-control statements layered on Better Auth's
membership primitive, not a parallel identity system, and not a new dependency.

### One role vocabulary, not two (decided 2026-07-29)

Two role vocabularies existed and are now merged into one. `principal.role` held
display labels ("Workspace admin" / "Modeller" / "Reviewer") that the Members screen
showed and edited; `member.role` held the real permission (Owner/Steward/Contributor/
Reader) and had no API of its own. The Members screen therefore looked like access
management and was not — a documented case set a member's `principal.role` to
"Modeller" while their `member.role`, the value that actually gated anything, stayed
Reader.

The display labels are deleted. The Members screen shows and edits the real role —
one vocabulary, one field, one source of truth. Two rules go with the merge, both
server-enforced:

- **Only an Owner may change a role.** A role change is itself gated at Owner rank
  (see the rank table above).
- **The last Owner cannot be demoted.** A deployment must always retain at least one
  Owner; this is the state invariant the rank cannot express on its own (see above).

Built and verified: `PATCH /api/v1/members/{id}` writes `member.role`, the display
labels are gone, and the Members screen edits the real role.

### Resolution

Effective role membership is resolved through Better Auth's organization/member APIs
and the `createAccessControl` statements above. Code must **not** hardcode role tables
— call the session/organization resolution API and act on the returned effective role.

### Enforcement at the API boundary

RBAC is enforced **server-side at the API boundary only**; the server check is the real
boundary and stays so regardless of what the UI does. Client-side gating, where it
exists, is never the security boundary.

**Controls a role cannot use are disabled with a reason, not hidden (decided
2026-07-29).** Hiding a control a role cannot use hides the model itself — it teaches
nothing and, in a product whose two-tier pitch ("no expert needed to contribute") wants
contributing to feel open, hiding also erases the honest signal that a two-tier design
exists at all. A disabled control with a stated reason ("Merging requires the Steward
or Owner role") teaches the model instead of concealing it. The server check remains
the only security boundary; this is a UI honesty decision, not a second enforcement
layer.

**The accessibility consequence that follows.** A plain HTML `disabled` attribute is
not enough: a disabled button drops out of the tab order and takes its explanation with
it, so a keyboard or screen-reader user never learns why the control is unavailable.
The reason must reach both: `aria-disabled` keeps the element focusable and announced, paired
with a reason the user can read or hear. The native `disabled` attribute alone is not
acceptable. The accessibility gate that covers this is in
[`accessibility.md`](accessibility.md).

Two distinct denials, not to be confused:

- **401** — "who are you": no valid Better Auth session.
- **403** — "you may not": a valid session whose role lacks the required capability.
  The response is an RFC 9457 problem document (see `.SPEC.md` §8's error catalogue)
  using the `forbidden` type and naming the required permission in `detail`:

```json
{
  "type": "https://weave.dev/problems/forbidden",
  "title": "Insufficient permission",
  "status": 403,
  "detail": "Merging a proposal requires the Steward or Owner role.",
  "instance": "/api/v1/proposals/{id}/merge"
}
```

Every request carries a Better Auth session; the app validates organization membership
and role, and rejects unauthorised operations with **HTTP 403**, and the denial is
recorded to the audit table (see [`audit-immutability.md`](audit-immutability.md)).

The enforcement point is `withChaos`, the single wrapper every `/api/v1` route passes
through: it calls `requireSession` and then `requirePermission`, which resolves the route's
required permission from one table and is **fail-closed** — a mutating method the table does
not describe is refused. Forgetting the table is a 403 in development, not an ungated
endpoint in production. A test walks the route directory to catch an unmapped route.

**Rules:**

- Every route declares its required capability via the helper — no implicit
  "logged-in means allowed".
- A 403 problem document names the permission the caller is missing. It is 403 and not
  404 deliberately: the caller is signed in and the route is in the published contract, so
  the honest answer is which permission is absent.
- Routing a user to an area their role cannot use returns a **403 state**, not a blank
  shell.
- **Denials are not audited today.** A successful role change appends a provenance
  activity in the same transaction as the update; a refused one writes nothing. Auditing
  denials is unbuilt — do not cite it as a control.
- Client-side gating is for UX only; it is never the security boundary. Controls a role
  cannot use are `disabled` with a stated reason reachable by keyboard and screen reader
  (see "Controls a role cannot use are disabled with a reason, not hidden" above) — not
  hidden, and never treated as the security boundary.

### Revocation

**ADVISORY** — the "mandatory" stale-session test below is not implemented as a named command.

Member removal or a role change is enforced by short session TTL plus Better Auth's session
invalidation on membership change. The next request bearing a stale session is rejected within
the bounded latency. Do not implement a second "immediate" path — there is one mechanism and
one latency.

**Test (mandatory):** after a member is removed, the next request with their prior
session is rejected within the bounded latency.

## Tenant-scoping enforcement (intra-deployment: organizations/workspaces)

**ADVISORY** — deliberately: this section records what is NOT built.

**Nothing scopes data by organization today, and that is deliberate.** Verified 2026-07-28:
no migration defines an `organization_id` column, and no query in `app/src/lib/store/`
filters by organization — `MAIN_GRAPH` is one hardcoded constant. A member of one workspace
can read every other workspace's data in the same deployment.

That is consistent with `.SPEC.md` §7, which makes fail-closed per-tenant isolation a
backlog concern for a hosted multi-customer product rather than an MVP trust boundary:
one tenant per deployment means there is no cross-customer data in the database to
isolate. Workspaces are teams inside one company, not a security boundary, and
`app/src/lib/auth/index.ts` says so in a `ponytail:` comment beside the code.

This section previously described an `organization_id` predicate injected by a base
repository layer, and a named-graph-per-organization convention with middleware rejecting
unscoped queries. **None of that exists.** It was removed rather than left standing: a
standard that prescribes enforcement nobody implements reads as a control to an auditor and
is worth less than silence.

The design rule that DOES hold, and is worth keeping for the day the hosted model arrives:
resolve "which organization" explicitly at the request boundary rather than assuming a
single global scope, so scoping can be introduced without rewriting every call site.

### What IS enforced on the SPARQL surface

**MACHINE-ENFORCED** (`pnpm test:unit`) — `src/lib/sparql/store.test.ts` pins the read-only allowlist; `semgrep` (`.semgrep/weave.yml`, rule `no-sparql-interpolation`) catches interpolated query strings.

Read-only execution is real and structural — `app/src/lib/sparql/store.ts` runs generated
and caller-supplied queries through an allowlist on the query form, and the module never
references the update API. `.SPEC.md` §7 makes this binding: a generated NL→SPARQL query or
an MCP read tool can never write. Writes go through the proposal grammar.

Two gaps on that surface are known and not yet closed, both flagged in `docs/risks.md`:
`SERVICE` (federated query) is not blocked, which is an SSRF vector once P5 lets an LLM
generate queries; and there is no query cost or time cap, so an expensive query is a
same-process denial of service.

**Backlog (future, hosted multi-customer model):** per-customer isolation via SPARQL query
rewriting or a store-per-customer scheme, with a mandatory cross-tenant-read test across
customers. Not implemented now — call this out explicitly if a change starts assuming a
shared, multi-customer database.

## Service-principal identity

**ADVISORY**

Background jobs (pg-boss) and any automation act under a named, least-privilege service
principal, distinct from any human session:

- The canonical principal IRI appears in **PROV-O** provenance and in **every audit
  entry** the principal generates.
- **Two distinct auth paths, never mixed:**
  - Human → **Better Auth session** (cookie-based).
  - Machine (background job / automation) → a service-principal identity scoped to its task,
    never a human's session token.
- A principal attempting an out-of-scope action is **denied (least-privilege) and
  logged** to the audit table.
- Secrets are read from the environment or a managed secret store — never inlined, never
  logged.

## Checklist (generated code must satisfy)

**ADVISORY** — except the route-permission sweep and read-only SPARQL items, covered by `pnpm test:unit` as labelled above.

- [ ] Every API route declares a required capability, checked as `member.rank >=
    requiredRank`; no implicit allow.
- [ ] Unauthorised op → HTTP 403, `forbidden` problem type naming the required
      permission.
- [ ] Merge, publish and SHACL-shape-edit routes require Steward or Owner (rank ≥ 2);
      admin routes (members/roles, model keys, integrations) require Owner only (rank ≥ 3).
- [ ] The first-sign-up bootstrap path grants Owner alone, and it must be a value the
      role vocabulary accepts.
- [ ] A role change is Owner-only, and the last Owner in a deployment cannot be demoted —
      a state invariant enforced in the UPDATE's own WHERE clause so two concurrent
      demotions cannot both pass, returning 409 `conflict`.
- [ ] A successful role change appends a provenance activity in the same transaction.
- [ ] SPARQL exposed via the API is read-only by construction — an allowlist on the query
      form, and no reference to the update API from the query path.
- [ ] `SERVICE` is rejected before execution, and a query carries a cost or time cap. Both
      are OPEN — see `docs/risks.md`. They become exploitable when P5 lets a model generate
      the query text.
- [ ] Background/automation actions carry a canonical principal IRI in PROV-O + every audit
      entry; machine auth is a scoped service principal, never a human's Better Auth session.
- [ ] Per-customer (hosted multi-tenant) graph isolation is treated as backlog, not built now.
- [ ] Controls a role cannot use are `disabled` with a stated, keyboard/screen-reader
      -reachable reason — never hidden, and never the security boundary.
- [ ] No Agent role exists yet (deferred to P5); do not add one, and do not assume every
      principal fits the rank — the MCP agent principal will not.
