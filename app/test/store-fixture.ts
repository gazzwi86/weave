/**
 * The store, over the seed JSON, for tests that run with no database.
 *
 * `vitest.config.ts` aliases `@/lib/store` to this file, so route tests exercise the
 * real handlers — validation, problem documents, pagination, idempotency — against
 * the same Bellbird fixtures the database is seeded from, and `pnpm gate` needs
 * no Postgres. The SQL those functions really run is covered by `pnpm e2e` against
 * the live stack; `e2e/api/contracts.spec.ts` says so in its header.
 *
 * This file is NOT application code and lives outside `src/` deliberately: the seed
 * JSON is un-importable from the app (eslint forbids `@seed/*` under `src/`), and
 * nothing here ships in a build.
 */
import { randomUUID } from "node:crypto";

import activityJson from "@seed/data/activity.json";
import governanceJson from "@seed/data/governance.json";
import graphJson from "@seed/data/graph.json";
import integrationsJson from "@seed/data/integrations.json";
import interviewsJson from "@seed/data/interviews.json";
import membersJson from "@seed/data/members.json";
import modelsJson from "@seed/data/models.json";
import notificationsJson from "@seed/data/notifications.json";
import proposalsJson from "@seed/data/proposals.json";
import termsJson from "@seed/data/terms.json";
import wikiJson from "@seed/data/wiki.json";
import workspaceJson from "@seed/data/workspace.json";
import { z } from "zod";

import { applyFilter, type FilterClause } from "@/lib/api/filter";
import type { Page } from "@/lib/db/page";
import { ActivitySchema, ProvAgentSchema } from "@/lib/schemas/activity";
import { GovDocumentSchema, RuleSchema, StatementSchema } from "@/lib/schemas/governance";
import type {
  GovernanceResponse,
  NewRule,
  NewStatement,
  Rule,
  Statement,
  StatementPatch,
} from "@/lib/schemas/governance";
import { ShaclError, compileShape } from "@/lib/shacl";
// Pure constraint-string builder, real module (not aliased) — same reasoning as
// `typeId` below: one grammar `compileShape` parses, not a second hand-written copy.
import { constraintClause } from "@/lib/store/governance";
import { GraphSchema } from "@/lib/schemas/graph";
import type {
  EntityDetail,
  ExploreGraphResponse,
  GraphNode,
  Kind,
  ModelVersion,
} from "@/lib/schemas/graph";
import type { ExtendType, NewType, TypeRecord } from "@/lib/schemas/types";
import { IntegrationSchema } from "@/lib/schemas/integrations";
import { InterviewsResponseSchema } from "@/lib/schemas/interviews";
import { MemberSchema, type Member } from "@/lib/schemas/members";
import { ModelsConfigSchema } from "@/lib/schemas/models";
import { NotificationSchema, type Notification } from "@/lib/schemas/notifications";
import { ProposalSchema, TripleDiffSchema } from "@/lib/schemas/proposals";
import type {
  Proposal,
  ProposalChange,
  ProposalsResponse,
} from "@/lib/schemas/proposals";
import { mergeNotification } from "@/lib/store/merge";
import type { MergeResult } from "@/lib/store/merge";
import type { NewNotification } from "@/lib/store/notifications";
// Pure id-derivation, real modules (not aliased) — the same notification-copy
// algorithms the real store uses, not a second hand-written copy that could drift.
import { reviewNotification } from "@/lib/store/proposals";
import { typeId } from "@/lib/store/types";
import { publishNotification } from "@/lib/store/versions";
import { TermSchema, type GlossaryResponse, type Term } from "@/lib/schemas/terms";
import { WikiPageSchema, WikiPageTypeSchema } from "@/lib/schemas/wiki";
import type { WikiListResponse, WikiPage } from "@/lib/schemas/wiki";
import type { ActivityResponse } from "@/lib/schemas/activity";
import type { IntegrationsResponse } from "@/lib/schemas/integrations";
import type { InterviewsResponse } from "@/lib/schemas/interviews";
import type { ModelsConfig } from "@/lib/schemas/models";
import type { NotificationPreferences } from "@/lib/schemas/notification-preferences";
import type { NotificationsResponse } from "@/lib/schemas/notifications";
import { WorkspaceSchema, type Workspace } from "@/lib/schemas/workspace";

const graph = GraphSchema.parse(graphJson);
const terms = z.array(TermSchema).parse(termsJson);
let members = z.array(MemberSchema).parse(membersJson);
let notifications = z.array(NotificationSchema).parse(notificationsJson);
/** Notifications `fixtureNotify` created since the last `resetNotifications()`. */
let notificationsCreated: Notification[] = [];
const GOVERNANCE_SCHEMA = z.object({
  documents: z.array(GovDocumentSchema),
  statements: z.array(StatementSchema),
  rules: z.array(RuleSchema),
});
const governance = GOVERNANCE_SCHEMA.parse(governanceJson);
const activity = z
  .object({ agents: z.record(z.string(), ProvAgentSchema), log: z.array(ActivitySchema) })
  .parse(activityJson);
const ProposalsFixtureSchema = z.object({
  proposals: z.array(ProposalSchema),
  tripleDiffs: z.record(z.string(), TripleDiffSchema),
});
let proposals = ProposalsFixtureSchema.parse(proposalsJson);

/** `setChangeStatus`/`mergeProposal`/`publishVersion` all mutate in place — a suite
 *  that reviews, merges or publishes must undo it (same shape as `resetMembers`). */
export function resetProposals(): void {
  proposals = ProposalsFixtureSchema.parse(proposalsJson);
}
const wiki = z
  .object({
    types: z.array(WikiPageTypeSchema),
    sections: z.record(z.string(), z.string()),
    pages: z.array(WikiPageSchema),
  })
  .parse(wikiJson);
const integrations = z
  .object({
    integrations: z.array(IntegrationSchema),
    ingestSources: z.array(z.string()),
  })
  .parse(integrationsJson);
const models = ModelsConfigSchema.parse(modelsJson);
let workspace = WorkspaceSchema.parse(workspaceJson);
let notificationPrefs: NotificationPreferences = {};
const interviews = InterviewsResponseSchema.parse(interviewsJson);

const slice = <T>(rows: T[], page: Page): { rows: T[]; total: number } => ({
  rows: rows.slice(page.offset, page.offset + page.limit),
  total: rows.length,
});

const shaclCounts = (
  rules: readonly Rule[],
): { violations: number; warnings: number } => {
  const count = (sev: Rule["severity"]): number =>
    rules.reduce((n, r) => n + (r.severity === sev ? r.fails.length : 0), 0);
  return { violations: count("violation"), warnings: count("warning") };
};

// ── graph ──────────────────────────────────────────────────────────────────

export const loadGraph = (): Promise<typeof graph> => Promise.resolve(graph);

export const exploreSlice = (): Promise<ExploreGraphResponse> =>
  Promise.resolve({
    ...graph,
    stats: {
      entities: graph.nodes.length,
      relations: graph.edges.length,
      ...shaclCounts(governance.rules),
    },
  });

export const entitiesPage = (
  clauses: readonly FilterClause[],
  page: Page,
): Promise<{ rows: GraphNode[]; total: number }> =>
  Promise.resolve(slice(applyFilter(graph.nodes, [...clauses]), page));

export function entityDetail(id: string): Promise<EntityDetail | null> {
  const entity = graph.nodes.find((n) => n.id === id);
  if (!entity) return Promise.resolve(null);
  const nodeRef = (nid: string): EntityDetail["relations"][number]["entity"] => {
    const n = graph.nodes.find((x) => x.id === nid);
    return n
      ? { id: n.id, name: n.name, kind: n.kind }
      : { id: nid, name: nid, kind: "artefact" };
  };
  const relations: EntityDetail["relations"] = graph.edges
    .filter((e) => e.source === id || e.target === id)
    .map((e) => ({
      direction: e.source === id ? "out" : "in",
      connector: e.connector,
      connectorLabel: graph.connectors[e.connector].label,
      entity: nodeRef(e.source === id ? e.target : e.source),
    }));
  const page = wiki.pages.find((p) => p.entities.includes(id));
  return Promise.resolve({
    entity,
    kind: { id: entity.kind, ...graph.kinds[entity.kind] },
    relations,
    terms: terms
      .filter((t) => t.entities.includes(id))
      .map((t) => ({ term: t.term, definition: t.definition, status: t.status })),
    wikiPage: page ? { id: page.id, title: page.title } : null,
  });
}

/** `createType`/`extendType` mutate `graph.kinds` in place — a test that adds a
 * custom type changes what the next test's register looks like, same story as
 * `resetMembers()`. */
export function resetTypes(): void {
  graph.kinds = GraphSchema.parse(graphJson).kinds;
}

export function createType(input: NewType): Promise<TypeRecord | null> {
  const id = typeId(input.label);
  const kinds = graph.kinds as Record<string, Kind>;
  if (id in kinds) return Promise.resolve(null);
  const kind: Kind = {
    label: input.label,
    stratum: input.stratum,
    color: "#22d3ee",
    shape: "roundsquare",
    solid: input.solid,
    description: input.description,
    properties: input.properties,
    custom: true,
  };
  kinds[id] = kind;
  return Promise.resolve({ id, ...kind });
}

export function extendType(id: string, input: ExtendType): Promise<TypeRecord | null> {
  const kinds = graph.kinds as Record<string, Kind>;
  const kind = kinds[id];
  if (!kind) return Promise.resolve(null);
  kind.properties = [...(kind.properties ?? []), ...input.properties];
  return Promise.resolve({ id, ...kind });
}

// ── glossary ───────────────────────────────────────────────────────────────

export function glossarySlice(): Promise<GlossaryResponse> {
  const covered = new Set(terms.flatMap((t) => t.entities));
  return Promise.resolve({
    terms,
    gaps: graph.nodes
      .filter((n) => !covered.has(n.id))
      .map((n) => ({ id: n.id, name: n.name, kind: n.kind })),
  });
}

export function createTerm(term: Term): Promise<Term | null> {
  if (terms.some((t) => t.term.toLowerCase() === term.term.toLowerCase())) {
    return Promise.resolve(null);
  }
  terms.push(term);
  return Promise.resolve(term);
}

export function findTerm(name: string): Promise<Term | null> {
  return Promise.resolve(terms.find((t) => t.term === name) ?? null);
}

export function updateTerm(
  name: string,
  patch: Pick<
    Term,
    "definition" | "aka" | "broader" | "narrower" | "related" | "entities"
  >,
): Promise<Term | null> {
  const index = terms.findIndex((t) => t.term === name);
  if (index === -1) return Promise.resolve(null);
  const merged: Term = { ...terms[index], ...patch };
  terms[index] = merged;
  return Promise.resolve(merged);
}

export function deleteTerm(name: string): Promise<boolean> {
  const index = terms.findIndex((t) => t.term === name);
  if (index === -1) return Promise.resolve(false);
  terms.splice(index, 1);
  return Promise.resolve(true);
}

// ── governance ─────────────────────────────────────────────────────────────

export const governanceSlice = (): Promise<GovernanceResponse> =>
  Promise.resolve({
    ...governance,
    stats: { shapes: governance.rules.length, ...shaclCounts(governance.rules) },
  });

/** Rule/statement mutations below edit `governance.*` in place — a test that commits
 * or retires one changes what the next test's fixture looks like, same story as
 * `resetTypes()`/`resetMembers()`. */
export function resetGovernance(): void {
  const fresh = GOVERNANCE_SCHEMA.parse(governanceJson);
  governance.documents = fresh.documents;
  governance.statements = fresh.statements;
  governance.rules = fresh.rules;
}

export function commitRule(input: NewRule): Promise<Rule> {
  const severity = input.severity.toLowerCase() as Rule["severity"] | "info";
  if (severity === "info") {
    throw new ShaclError(
      "sh:Info shapes cannot be committed yet — shacl_shape only stores Violation or Warning severities.",
    );
  }
  const constraint_ = constraintClause(input.path, input.constraintType);
  compileShape({
    id: input.id,
    target_kind: input.targetKindId,
    severity,
    constraint_,
    message: input.message,
  });
  const rule: Rule = {
    id: input.id,
    targetKind: input.targetKindId,
    targetLabel: input.targetLabel,
    path: input.path,
    severity,
    constraint: constraint_,
    message: input.message,
    source: "hand-authored",
    targets: 0,
    fails: [],
  };
  const i = governance.rules.findIndex((r) => r.id === input.id);
  if (i >= 0) governance.rules[i] = rule;
  else governance.rules.push(rule);
  return Promise.resolve(rule);
}

export function retireRule(id: string): Promise<boolean> {
  const i = governance.rules.findIndex((r) => r.id === id);
  if (i < 0) return Promise.resolve(false);
  governance.rules.splice(i, 1);
  for (const s of governance.statements) if (s.shape === id) s.shape = null;
  return Promise.resolve(true);
}

export function createStatement(input: NewStatement): Promise<Statement | null> {
  if (governance.statements.some((s) => s.name === input.name))
    return Promise.resolve(null);
  const statement: Statement = { ...input, shape: null };
  governance.statements.push(statement);
  return Promise.resolve(statement);
}

export function updateStatement(
  name: string,
  patch: StatementPatch,
): Promise<Statement | null> {
  const statement = governance.statements.find((s) => s.name === name);
  if (statement === undefined) return Promise.resolve(null);
  Object.assign(statement, patch);
  return Promise.resolve(statement);
}

export function deleteStatement(name: string): Promise<boolean> {
  const i = governance.statements.findIndex((s) => s.name === name);
  if (i < 0) return Promise.resolve(false);
  governance.statements.splice(i, 1);
  return Promise.resolve(true);
}

// ── activity ───────────────────────────────────────────────────────────────

export interface ActivityFilter {
  agent: string | null;
  type: string | null;
  from: string;
  to: string;
}

export function activityPage(
  filter: ActivityFilter,
  page: Page,
): Promise<{ slice: ActivityResponse; total: number }> {
  const filtered = activity.log.filter(
    (e) =>
      (filter.agent === null || e.agent === filter.agent) &&
      (filter.type === null || e.type === filter.type) &&
      e.date >= filter.from &&
      e.date <= filter.to,
  );
  const { rows, total } = slice(filtered, page);
  return Promise.resolve({ slice: { agents: activity.agents, items: rows }, total });
}

// ── members ────────────────────────────────────────────────────────────────

/** `setMemberRole` mutates in place, so a suite that changes roles must undo it. */
export function resetMembers(): void {
  members = z.array(MemberSchema).parse(membersJson);
  roleChangeLog = [];
}

export const listMembers = (): Promise<Member[]> => Promise.resolve(members);

export const findMember = (id: string): Promise<Member | null> =>
  Promise.resolve(members.find((m) => m.id === id) ?? null);

const holdsOwner = (role: string): boolean =>
  role.split(",").some((r) => r.trim() === "owner");

/**
 * Mirrors src/lib/store/members.ts — including the LAST-OWNER GUARD, which is a WHERE
 * clause there and so unreachable from a test with no database. Re-stating it here is
 * the price of the fixture.
 *
 * THIS COPY IS NOT COVERAGE OF THAT GUARD. Delete the `EXISTS` from the real
 * UPDATE_ROLE_SQL and every unit test asserting the 409 stays green, because they assert
 * against the re-implementation below. The test that fails is
 * `e2e/api/contracts.spec.ts` → "The last Owner cannot be demoted", which PATCHes the
 * live API over HTTP; verified by deleting the clause and watching only that one break.
 * Keep the two rules in step, and change nothing here expecting the e2e test to notice.
 */
// Extra args (the caller's email) are ignored — the fixture has no session.
/*
 * `actor` is recorded, not ignored. The real `setMemberRole` writes a provenance
 * activity naming whoever pressed the button, and §4 makes that the point of the
 * audit trail — so a fixture that dropped the argument left the only compliance-
 * relevant part of a role change with no unit coverage at all. `roleChangeLog`
 * below is what a test asserts against.
 */
export interface RoleChange {
  actor: string;
  id: string;
  from: string;
  to: string;
}
let roleChangeLog: RoleChange[] = [];

/** The role changes recorded since the last reset, oldest first. */
export const roleChanges = (): readonly RoleChange[] => roleChangeLog;

export function setMemberRole(
  id: string,
  role: string,
  actor: string,
): Promise<
  { ok: true; member: Member } | { ok: false; reason: "no-member" | "last-owner" }
> {
  const member = members.find((m) => m.id === id);
  if (!member) return Promise.resolve({ ok: false, reason: "no-member" } as const);
  if (
    holdsOwner(member.role) &&
    !holdsOwner(role) &&
    !members.some((m) => m.id !== id && holdsOwner(m.role))
  ) {
    return Promise.resolve({ ok: false, reason: "last-owner" } as const);
  }
  roleChangeLog.push({ actor, id, from: member.role, to: role });
  member.role = role;
  return Promise.resolve({ ok: true, member } as const);
}

// ── proposals ──────────────────────────────────────────────────────────────

export const proposalsSlice = (): Promise<ProposalsResponse> =>
  Promise.resolve({
    currentVersion: graph.currentVersion,
    versions: graph.versions,
    proposals: proposals.proposals,
    tripleDiffs: proposals.tripleDiffs,
  });

export const findProposal = (id: string): Promise<Proposal | null> =>
  Promise.resolve(proposals.proposals.find((p) => p.id === id) ?? null);

/**
 * Fixture stand-in for `createNotification` (store/notifications.ts): no `principal`
 * table or `notification_preference` join to run here, so the gate is the same sparse
 * override map `notificationPrefs` below already holds for the ONE signed-in fixture
 * session — there is only ever one recipient in this universe, so "the recipient's own
 * preference" and "the fixture's preference map" are the same thing. `recipientName`
 * is accepted (matching the real signature) so a future multi-principal fixture has
 * somewhere to plug in; unused today, same story as `createProposal`'s `author`.
 */
function fixtureNotify(
  _recipientName: string,
  prefId: string,
  input: NewNotification,
): void {
  if (notificationPrefs[prefId] === false) return;
  const created: Notification = {
    id: `n-${randomUUID()}`,
    category: input.category,
    read: false,
    title: input.title,
    body: input.body,
    context: input.context,
    when: input.when,
    link: input.link,
  };
  notifications = [created, ...notifications];
  notificationsCreated = [...notificationsCreated, created];
}

/**
 * "Start a change proposal" — mirrors `insertProposal` (store/proposals.ts): a
 * server-generated id, `status: "open"`, `opened: "Just now"`, an empty change/conflict
 * list. `author` is accepted (matching the real signature) but not echoed onto the
 * fixture row — nothing here reads `owner` back out.
 */
export function createProposal(
  name: string,
  intent: string,
  author: string,
): Promise<Proposal> {
  const created: Proposal = {
    id: randomUUID(),
    name,
    status: "open",
    owner: author,
    opened: "Just now",
    intent: intent === "" ? "No intent recorded yet." : intent,
    approvals: 0,
    changes: [],
    conflicts: [],
  };
  proposals.proposals.unshift(created);
  return Promise.resolve(created);
}

/** "v14" -\> "v15", mirroring `lib/store/versions.ts`'s own duplicated helper. */
function nextVersionId(currentVersion: string): string {
  const n = Number.parseInt(currentVersion.replace(/^v/, ""), 10);
  return Number.isNaN(n) ? "next" : `v${String(n + 1)}`;
}

/**
 * "Review & publish draft" — mirrors `publishVersion` (store/versions.ts): mints the
 * next version over the (already-current) graph and flips which row is current. No
 * separate `graph_id`/`MAIN_GRAPH` term to intern here — the fixture has one graph.
 */
export function publishVersion(
  releaseNote: string,
  actor: string,
): Promise<ModelVersion> {
  const nextId = nextVersionId(graph.currentVersion);
  const publishedAt = new Date().toISOString().slice(0, 16).replace("T", " ");
  for (const v of graph.versions) v.current = false;
  const version: ModelVersion = {
    id: nextId,
    publishedAt,
    by: actor,
    current: true,
    releaseNote,
  };
  graph.versions.unshift(version);
  graph.currentVersion = nextId;
  // Stamps the changeset, same transaction as the real store (migrations/0020): every
  // merged-and-unpublished proposal is what this version publishes.
  const stampedAuthors = new Set<string>();
  for (const [i, p] of proposals.proposals.entries())
    if (p.status === "merged" && p.publishedInVersionId === undefined) {
      proposals.proposals[i] = { ...p, publishedInVersionId: nextId };
      stampedAuthors.add(p.owner);
    }
  // One notification per author, not per proposal (mirrors store/versions.ts); never
  // the publisher's own.
  stampedAuthors.delete(actor);
  for (const author of stampedAuthors) {
    fixtureNotify(author, "version-published", publishNotification(nextId, releaseNote));
  }
  return Promise.resolve(version);
}

/**
 * Merge, with no database and therefore no SHACL gate — there is no store to
 * materialise the post-merge view against and no `shacl_shape` rows to run.
 *
 * So an UNRESOLVED CONFLICT stands in for a blocking violation: it is the one refusal
 * the seed JSON can express, it lands in the same `blocking` shape, and it exercises
 * the route's actual branch (200 + merged:false + a non-empty list). The real gate is
 * `src/lib/store/merge.ts` and `pnpm e2e` drives it against the live stack.
 */
/**
 * The real store takes the acting session's name as a second argument and records it;
 * this one has no ledger to record anything in, so it does not declare the parameter —
 * the route passes it and JS drops it.
 */
export function mergeProposal(
  id: string,
  actor?: string,
  how: { reject?: readonly number[] } = {},
): Promise<MergeResult | null> {
  const proposal = proposals.proposals.find((p) => p.id === id);
  if (!proposal) return Promise.resolve(null);
  const blocking: MergeResult["blocking"] = proposal.conflicts
    .filter((c) => c.pick === null)
    .map((c) => ({
      focusNode: `urn:weave:conflict:${proposal.id}`,
      resultPath: "",
      inversePath: false,
      value: null,
      resultSeverity: "Violation",
      sourceShape: "UnresolvedConflictShape",
      sourceConstraintComponent: "sh:MinCountConstraintComponent",
      resultMessage: c.question,
    }));
  const report: MergeResult["report"] = {
    graph: "urn:weave:graph:main",
    conforms: blocking.length === 0,
    results: blocking,
    shapes: [],
    stats: { shapes: 0, violations: blocking.length, warnings: 0, info: 0 },
  };
  if (blocking.length > 0)
    return Promise.resolve({
      merged: false,
      report,
      blocking,
      added: 0,
      removed: 0,
      movedToFollowUp: 0,
      rejected: 0,
    });
  // The disposition of the non-accepted changes, mirroring `store/merge.ts`: named
  // seqs rejected in place, the rest carried to a follow-up proposal that really is
  // appended to the fixture — the route's `followUpId` has to point at something.
  const named = new Set(how.reject ?? []);
  const left = proposal.changes
    .map((c, seq) => ({ c, seq }))
    .filter(({ c }) => c.status !== "accepted");
  const rejected = left.filter(({ seq }) => named.has(seq));
  const carried = left.filter(({ seq }) => !named.has(seq));
  for (const { seq } of rejected)
    proposal.changes[seq] = { ...proposal.changes[seq], status: "rejected" };
  let followUpId: string | undefined;
  if (carried.length > 0) {
    const followUp: Proposal = {
      id: randomUUID(),
      name: `${proposal.name} — follow-up`,
      status: "open",
      owner: proposal.owner,
      opened: "Just now",
      intent: `Changes left behind when “${proposal.name}” merged — still to review.`,
      approvals: 0,
      changes: carried.map(({ c }) => c),
      conflicts: [],
    };
    proposals.proposals.unshift(followUp);
    followUpId = followUp.id;
  }
  proposal.changes = proposal.changes.filter(
    (_, seq) => !carried.some((m) => m.seq === seq),
  );
  proposal.status = "merged";
  if (actor !== undefined && actor !== proposal.owner) {
    fixtureNotify(
      proposal.owner,
      "proposal-reviews",
      mergeNotification(
        proposal.name,
        followUpId === undefined ? undefined : `${proposal.name} — follow-up`,
      ),
    );
  }
  return Promise.resolve({
    merged: true,
    report,
    blocking: [],
    added: 1,
    removed: 0,
    followUpId,
    movedToFollowUp: carried.length,
    rejected: rejected.length,
  });
}

export function addProposalChange(
  id: string,
  change: ProposalChange,
): Promise<ProposalChange | null> {
  const proposal = proposals.proposals.find((p) => p.id === id);
  if (!proposal) return Promise.resolve(null);
  // `COALESCE($7, 'pending')` in the real ADD_CHANGE_SQL — a staged change is
  // pending review until someone decides, and merge counts on that being explicit.
  const staged: ProposalChange = { ...change, status: change.status ?? "pending" };
  proposal.changes.push(staged);
  return Promise.resolve(staged);
}

/**
 * P5's per-change review, over the seed fixture: `seq` is the change's index in its
 * proposal's array, matching the real store's `(proposal_id, seq)` — both are assigned
 * in append order, 0-based, starting from `addProposalChange`'s push above. No
 * `reviewNote` in the return value: the real `RETURNING` clause (store/proposals.ts)
 * never selects `review_note` either — it is written, not echoed back.
 *
 * `reviewNote`/`actor` mirror the real signature (Notifications write side,
 * 2026-07-31): `actor` is who reviewed, and — same skip as `mergeProposal` above —
 * no notification fires when the reviewer is the proposal's own author.
 */
export function setChangeStatus(
  id: string,
  seq: number,
  status: "accepted" | "rejected",
  reviewNote?: string,
  actor?: string,
): Promise<ProposalChange | null> {
  const proposal = proposals.proposals.find((p) => p.id === id);
  const change = proposal?.changes[seq];
  if (!proposal || !change) return Promise.resolve(null);
  const updated: ProposalChange = { ...change, status };
  proposal.changes[seq] = updated;
  if (actor !== undefined && actor !== proposal.owner) {
    fixtureNotify(
      proposal.owner,
      "proposal-reviews",
      reviewNotification(proposal.name, updated, status, actor, reviewNote),
    );
  }
  return Promise.resolve(updated);
}

// ── settings ───────────────────────────────────────────────────────────────

/**
 * Per-member read overrides — mirrors `notification_read` (migration 0015).
 * Keyed `${memberId}:${notificationId}` so one member's mark-read can never leak
 * into another's slice; `resetNotificationReads` is what a suite that marks
 * things read must call to undo it (same shape as `resetMembers` above).
 */
const readByMember = new Set<string>();
const readKey = (memberId: string, id: string) => `${memberId}:${id}`;
const isReadFor = (memberId: string, n: Notification): boolean =>
  n.read || readByMember.has(readKey(memberId, n.id));

export function resetNotificationReads(): void {
  readByMember.clear();
}

/** `fixtureNotify`'s writes since the last reset — undoes the `unshift`, same shape
 *  as `resetMembers`/`resetNotificationReads` above. */
export function resetNotifications(): void {
  notifications = z.array(NotificationSchema).parse(notificationsJson);
  notificationsCreated = [];
}

/** What `fixtureNotify` has created since the last reset — a route test's assertion
 *  surface for "no notification before, one after". */
export const createdNotifications = (): readonly Notification[] => notificationsCreated;

export const notificationsSlice = (memberId: string): Promise<NotificationsResponse> => {
  const items = notifications.map((n) => ({ ...n, read: isReadFor(memberId, n) }));
  return Promise.resolve({ items, unread: items.filter((n) => !n.read).length });
};

export function markNotificationRead(id: string, memberId: string): Promise<boolean> {
  const found = notifications.some((n) => n.id === id);
  if (found) readByMember.add(readKey(memberId, id));
  return Promise.resolve(found);
}

export async function markAllNotificationsRead(
  memberId: string,
): Promise<NotificationsResponse> {
  for (const n of notifications) readByMember.add(readKey(memberId, n.id));
  return notificationsSlice(memberId);
}

export const integrationsSlice = (): Promise<IntegrationsResponse> =>
  Promise.resolve(integrations);

export const modelsSlice = (): Promise<ModelsConfig> => Promise.resolve(models);

export const interviewsSlice = (): Promise<InterviewsResponse> =>
  Promise.resolve(interviews);

export const workspaceSlice = (): Promise<Workspace> => Promise.resolve(workspace);

export const updateWorkspace = (next: Workspace): Promise<Workspace> => {
  workspace = next;
  return Promise.resolve(workspace);
};

/** `updateWorkspace` mutates in place, so a suite that edits it must undo it. */
export function resetWorkspace(): void {
  workspace = WorkspaceSchema.parse(workspaceJson);
}

export const notificationPreferencesSlice = (): Promise<NotificationPreferences> =>
  Promise.resolve(notificationPrefs);

export const setNotificationPreference = (
  _userId: string,
  prefId: string,
  enabled: boolean,
): Promise<NotificationPreferences> => {
  notificationPrefs = { ...notificationPrefs, [prefId]: enabled };
  return Promise.resolve(notificationPrefs);
};

/** `setNotificationPreference` mutates in place, so a suite that sets one must undo it. */
export function resetNotificationPreferences(): void {
  notificationPrefs = {};
}

// ── wiki ───────────────────────────────────────────────────────────────────

export function wikiList(): Promise<WikiListResponse> {
  return Promise.resolve({
    types: wiki.types,
    sections: wiki.sections,
    pages: wiki.pages.map((p) => ({
      id: p.id,
      title: p.title,
      type: p.type,
      tags: p.tags,
      entities: p.entities,
      ...(p.governanceDoc === undefined ? {} : { governanceDoc: p.governanceDoc }),
      by: p.by,
      when: p.when,
    })),
  });
}

export const wikiPage = (path: string): Promise<WikiPage | null> =>
  Promise.resolve(wiki.pages.find((p) => p.id === path) ?? null);
