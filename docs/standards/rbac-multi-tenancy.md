---
type: Standard
title: RBAC & Multi-Tenancy
description: "Authorization model built on Better Auth's organization plugin, single-tenant-per-deployment isolation, and service-principal identity conventions."
tags: [standards, rbac, multi-tenancy, security]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/rbac-multi-tenancy.md
---

# RBAC & Multi-Tenancy Standards

Authorization is built on **Better Auth's organization plugin**: an organization is a workspace
(a team), and membership + role within that organization is the authorization boundary. Every
route and store method shares this one model. These rules gate generated code: a route or
store method that does not enforce them is a defect.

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

### Permission levels

Roles grant one of four ordered permission levels, per organization/area. Higher levels
subsume lower ones.

| Level | Grants | Example |
|-------|--------|---------|
| `read` | View entities, run SELECT queries, read audit | Compliance officer reads audit feed |
| `author` | `read` + create/edit instance data, run automations | Business analyst edits a node |
| `publish` | `author` + publish ontology versions / widget library | Enterprise architect ships a version |
| `admin` | `publish` + manage members, roles, connectors, settings | Workspace admin invites a user |

These map onto Better Auth's organization roles (`owner` / `admin` / `member`, extendable with
custom roles) — define the four levels above as the app's own role vocabulary layered on top of
Better Auth's membership primitive, rather than inventing a parallel identity system.

### Resolution

Effective role membership is resolved through Better Auth's organization/member APIs. Code
must **not** hardcode role tables — call the session/organization resolution API and act on
the returned effective level.

### Enforcement at the API boundary

RBAC is enforced **server-side at the API boundary**, never client-side.
Every request carries a Better Auth session; the app validates organization membership and
role, and rejects unauthorised operations with **HTTP 403**, and the denial is recorded to
the audit table (see [`audit-immutability.md`](audit-immutability.md)).

```ts
// Route handler helper — every mutating/reading route declares the level it needs.
function requireRole(level: PermissionLevel, area: Area) {
  return async (req: Request) => {
    const ctx = await getRequestContext(req);
    if (!ctx.member.has(level, area)) {
      await audit.record({
        eventType: "rbac.denied",
        actorPrincipalIri: ctx.principal.iri,
        targetIri: area,
      });
      throw new HttpError(403, "Insufficient permission.");
    }
    return ctx;
  };
}

export async function POST(req: Request) {
  const ctx = await requireRole("publish", "dashboard")(req);
  // ...
}
```

**Rules:**

- Every route declares its required `(level, area)` via the helper — no implicit
  "logged-in means allowed".
- A 403 denial **always** writes an audit entry before raising.
- Routing a user to a missing area returns a **403 state**, not a blank shell, and
  audits the denial.
- Client-side gating is for UX only; it is never the security boundary.

### Revocation

Member removal or a role change is enforced by short session TTL plus Better Auth's session
invalidation on membership change. The next request bearing a stale session is rejected within
the bounded latency. Do not implement a second "immediate" path — there is one mechanism and
one latency.

**Test (mandatory):** after a member is removed, the next request with their prior
session is rejected within the bounded latency.

## Tenant-scoping enforcement (intra-deployment: organizations/workspaces)

### Relational layer (Postgres)

Every organization-owned table carries an `organization_id` column. Scoping is enforced in a
**base query layer**, not ad-hoc per query.

```ts
// All org-scoped reads go through a base repository bound to the request's organization.
// The predicate is injected centrally — never left to the call site.
const widgets = await db
  .select()
  .from(widgetsTable)
  .where(eq(widgetsTable.organizationId, ctx.organizationId));
```

- No raw query may omit the `organization_id` predicate. Use the scoped repository
  base class; do not issue bare raw SQL against org-scoped tables.
- Use parameterised queries — never concatenate `organization_id` into SQL (see
  `rules/security.md`).

### RDF / SPARQL layer (in-process oxigraph over Postgres-backed quads)

Because the deployment model is one tenant (customer) per deployment, the RDF store holds
one customer's graph. Within that deployment, organization/workspace scoping over the graph
(if a customer's own teams need graph-level separation) follows the same pattern as the
relational layer: a named-graph-per-organization convention, with middleware that injects the
scope into every query and **rejects any unscoped query**.

- **SELECT-only from the API surface.** UPDATE/INSERT/DELETE rejected pre-execution at the API
  boundary. Writes go only through the ontology store module (never raw triple writes).
- **`SERVICE` blocked** (SSRF vector) — rejected before reaching the store.
- **Paginated**, no silent row cap — paginate instead of silently truncating.

```ts
function assertSafeSparql(query: string): void {
  const stripped = query.trim();
  if (!/^(PREFIX\s.*?\s)*SELECT\s/i.test(stripped)) {
    throw new Error("Only SELECT queries are supported.");
  }
  if (/\bSERVICE\b/i.test(query)) {
    throw new Error("SERVICE (federated) queries are not supported.");
  }
}
```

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

- [ ] Every API route declares a required `(level, area)`; no implicit allow.
- [ ] Unauthorised op → HTTP 403 **and** an audit entry.
- [ ] No org-scoped Postgres query omits the `organization_id` predicate; it is injected by
      the base layer, parameterised.
- [ ] SPARQL surface exposed via the API is SELECT-only, `SERVICE`-blocked, paginated; writes
      only via the store module.
- [ ] Background/automation actions carry a canonical principal IRI in PROV-O + every audit
      entry; machine auth is a scoped service principal, never a human's Better Auth session.
- [ ] Per-customer (hosted multi-tenant) graph isolation is treated as backlog, not built now.
