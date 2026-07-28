---
type: Standard
title: RBAC & Multi-Tenancy
description: "Role-based access control matrix (Owner/Steward/Contributor/Reader) built on Better Auth's organization plugin, single-tenant-per-deployment isolation, and service-principal identity conventions."
tags: [standards, rbac, multi-tenancy, security]
timestamp: 2026-07-28T00:00:00Z
resource: docs/standards/rbac-multi-tenancy.md
---

# RBAC & Multi-Tenancy Standards

Authorization is a **role-based access control matrix, enforced in code** (decided
2026-07-28, reversing the earlier "no bespoke RBAC" non-goal recorded in `.SPEC.md` §2).
It is built on **Better Auth's organization plugin**: an organization is a workspace (a
team), and membership + role within that organization is the authorization boundary.
Roles are implemented with Better Auth's own `createAccessControl` and the organization
plugin's access statements — **no new dependency**. Every route and store method shares
this one model. These rules gate generated code: a route or store method that does not
enforce them is a defect.

**Deployment model: one tenant per deployment.** Each customer runs their own instance
(container + Postgres database). There is no shared database serving multiple customers, and
no cross-customer data ever lives in the same rows. Within a single customer's deployment,
Better Auth organizations model *that customer's own* teams/workspaces — this is
intra-customer multi-tenancy (workspaces), not multi-customer SaaS tenancy.

A **hosted, multi-customer-per-database** deployment model (with per-tenant graph isolation via
SPARQL query rewriting or a dedicated store per customer) is an explicit **future/backlog**
concern, not part of the current architecture. Do not build query-rewriting tenant isolation
now; design the authorization boundary so it can be extended to that model later without a
rewrite (i.e., always resolve "which organization" explicitly rather than assuming a single
global scope).

## Authorization model

### The matrix (decided 2026-07-28)

Four named roles, per organization. Each is additive — a higher role has every
capability of the roles below it. This is the whole matrix; nothing beyond it is
implemented or implied.

| Capability | Owner | Steward | Contributor | Reader |
|---|---|---|---|---|
| Read graph, wiki, governance, audit, activity | yes | yes | yes | yes |
| Stage proposal changes, edit wiki, run interviews, create glossary terms | yes | yes | yes | no |
| Merge proposals, publish versions, edit SHACL shapes | yes | yes | no | no |
| Manage members and roles, model keys, integrations | yes | no | no | no |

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

**Bootstrap.** The first user to sign up in a deployment becomes **both Owner and
Steward** simultaneously. A deployment is never ownerless and never stewardless. The
Owner may hand the Steward role to someone else later; Owner stays a separate,
retained role rather than transferring wholesale, so admin/merge access survives a
Steward handover.

These roles map onto Better Auth's organization plugin via `createAccessControl` and
the plugin's access statements — the app's own role vocabulary (Owner/Steward/
Contributor/Reader) is defined as access-control statements layered on Better Auth's
membership primitive, not a parallel identity system, and not a new dependency.

### Resolution

Effective role membership is resolved through Better Auth's organization/member APIs
and the `createAccessControl` statements above. Code must **not** hardcode role tables
— call the session/organization resolution API and act on the returned effective role.

### Enforcement at the API boundary

RBAC is enforced **server-side at the API boundary only**. **UI affordances are not yet
role-aware** — this is a known gap, not a finished state: a Contributor still sees a
Merge button in the current UI and gets a 403 when they press it. Client-side gating,
where it exists, is cosmetic only and is never the security boundary.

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

```ts
// Route handler helper — every mutating/reading route declares the capability it needs.
function requireCapability(capability: Capability) {
  return async (req: Request) => {
    const ctx = await getRequestContext(req);
    if (!ctx.member.can(capability)) {
      await audit.record({
        eventType: "rbac.denied",
        actorPrincipalIri: ctx.principal.iri,
        targetIri: capability,
      });
      throw new ProblemError("forbidden", 403, `${capability} requires a higher role.`);
    }
    return ctx;
  };
}

export async function POST(req: Request) {
  const ctx = await requireCapability("proposals.merge")(req);
  // ...
}
```

**Rules:**

- Every route declares its required capability via the helper — no implicit
  "logged-in means allowed".
- A 403 denial **always** writes an audit entry before raising, and the problem
  document names the required permission.
- Routing a user to a missing area returns a **403 state**, not a blank shell, and
  audits the denial.
- Client-side gating is for UX only; it is never the security boundary. Making the UI
  role-aware (hiding/disabling controls a role cannot use) is not yet done — tracked as
  a known gap, not scheduled here.

### Revocation

Member removal or a role change is enforced by short session TTL plus Better Auth's session
invalidation on membership change. The next request bearing a stale session is rejected within
the bounded latency. Do not implement a second "immediate" path — there is one mechanism and
one latency.

**Test (mandatory):** after a member is removed, the next request with their prior
session is rejected within the bounded latency.

## Tenant-scoping enforcement (intra-deployment: organizations/workspaces)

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
- Secrets are read from a **managed secret store only** — never raw secret values passed
  to a principal, never logged (see `rules/security.md`).

## Checklist (generated code must satisfy)

- [ ] Every API route declares a required capability from the matrix; no implicit allow.
- [ ] Unauthorised op → HTTP 403, `forbidden` problem type naming the required
      permission, **and** an audit entry.
- [ ] Merge, publish and SHACL-shape-edit routes require Steward or Owner; admin routes
      (members/roles, model keys, integrations) require Owner only.
- [ ] The first-sign-up bootstrap path grants Owner and Steward together — never one
      without the other.
- [ ] SPARQL exposed via the API is read-only by construction — an allowlist on the query
      form, and no reference to the update API from the query path.
- [ ] `SERVICE` is rejected before execution, and a query carries a cost or time cap. Both
      are OPEN — see `docs/risks.md`. They become exploitable when P5 lets a model generate
      the query text.
- [ ] Background/automation actions carry a canonical principal IRI in PROV-O + every audit
      entry; machine auth is a scoped service principal, never a human's Better Auth session.
- [ ] Per-customer (hosted multi-tenant) graph isolation is treated as backlog, not built now.
- [ ] UI role-awareness is not required yet (known gap) — do not block a route on it, and
      do not claim the UI hides controls it does not yet hide.
