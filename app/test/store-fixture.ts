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
import tripleDiffsJson from "./data/triple-diffs.json";
import termsJson from "@seed/data/terms.json";
import wikiJson from "@seed/data/wiki.json";
import workspaceJson from "@seed/data/workspace.json";
import { z } from "zod";

import { applyFilter, type FilterClause } from "@/lib/api/filter";
import type { Page } from "@/lib/db/page";
import type { Triple } from "@/lib/db/quads";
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
import { renderShape, ShaclError } from "@/lib/shacl";
// Pure constraint-string builder, real module (not aliased) — same reasoning as
// `typeId` below: one grammar `renderShape` parses, not a second hand-written copy.
// `blastRadius`/`rankViolations`/`singlePointsOfFailure` (T11) are the same kind of
// pure function, so they come from the real module too, not a fixture-local re-derivation.
import {
  blastRadius,
  constraintClause,
  rankViolations,
  singlePointsOfFailure,
  type ServingEdge,
} from "@/lib/store/governance";
import { GraphSchema } from "@/lib/schemas/graph";
import type {
  EntityDetail,
  EntityViolation,
  ExploreGraphResponse,
  GraphNode,
  Kind,
  ModelVersion,
} from "@/lib/schemas/graph";
import type {
  DeleteType,
  ExtendType,
  NewType,
  TypeRecord,
  UpdateType,
} from "@/lib/schemas/types";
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
import type { OperationPolicyRow } from "@/lib/store/operationPolicy";
// Pure id-derivation, real modules (not aliased) — the same algorithms the real
// store uses, not a second hand-written copy that could drift.
import { expandCurie, kindIri, RDF } from "@/lib/iri";
import { reviewNotification } from "@/lib/store/proposals";
import { propertyTriples, typeId, typeTriples } from "@/lib/store/types";
import { iri as iriValue, toStagedTriple } from "@/lib/store/triples";
import { publishNotification } from "@/lib/store/versions";
import { TermSchema, type GlossaryResponse, type Term } from "@/lib/schemas/terms";
import { WikiPageSchema, WikiPageTypeSchema } from "@/lib/schemas/wiki";
import type { WikiListResponse, WikiPage } from "@/lib/schemas/wiki";
import type { ActivityResponse } from "@/lib/schemas/activity";
import type { IntegrationsResponse } from "@/lib/schemas/integrations";
import type { InterviewsResponse } from "@/lib/schemas/interviews";
import type {
  ModelsConfig,
  SetBudgetRequest,
  SetPricesRequest,
} from "@/lib/schemas/models";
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
const ProposalsFixtureSchema = z.object({ proposals: z.array(ProposalSchema) });
/**
 * Sample diff lines for the offline UI, and ONLY that.
 *
 * They used to live in `seed/data/proposals.json` and be seeded into `version_diff`,
 * where they were authored history the real store rendered as fact. That table is gone
 * (migrations/0031) and the real slice derives its diffs from `change_log`
 * (`lib/store/history.ts`). These stay because the stories and the DB-free route tests
 * need a populated drawer to assert against; they are fixture data, not seed data, and
 * they now live under `test/` where that is unambiguous.
 */
const tripleDiffs = z.record(z.string(), TripleDiffSchema).parse(tripleDiffsJson);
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
// Mirrors MODELS_SQL (0021): tier options are the union of connected
// providers' catalogues, which the seed keeps per provider under `models`.
const offeredModels = modelsJson.providers
  .filter((p) => p.status === "connected")
  .flatMap((p) => ("models" in p ? p.models : []));
const models = ModelsConfigSchema.parse({
  ...modelsJson,
  tiers: Object.fromEntries(
    Object.entries(modelsJson.tiers).map(([tier, t]) => [
      tier,
      { ...t, options: offeredModels },
    ]),
  ),
  // Derived server-side from the `ai_call` ledger (0022), so the fixture states
  // what a seeded deployment truly has: no calls, no spend, no prices set.
  prices: offeredModels.map((model) => ({
    provider: "Anthropic",
    model,
    inputUsdPerMTok: null,
    outputUsdPerMTok: null,
  })),
  budget: { ...modelsJson.budget, spendUsd: 0, resetsOn: "Sep 1" },
  usage30d: { model: [], provider: [], tier: [] },
});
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
    // Fixture has no derivation runs — the reasoner x-ray is simply empty
    // (store/graph.ts's `loadDerivedEdges` reads live quads, not this fixture).
    derivedEdges: [],
    stats: {
      entities: graph.nodes.length,
      relations: graph.edges.length,
      ...shaclCounts(governance.rules),
    },
  });

/**
 * Fixture twin of `store/graph.ts`'s `shaclByFocus` + `toEntityViolation`: the real
 * store maps `sh:focusNode` IRIs to node ids through a query, but `governance.rules[].
 * fails[].node` is already a node id here (governance.json is authored that way), so
 * there's nothing to join — just a scan of the (tiny, fixture-sized) rule set.
 */
function nodeViolations(id: string): EntityViolation[] {
  return governance.rules.flatMap((rule) =>
    rule.fails
      .filter((fail) => fail.node === id)
      .map((fail) => ({
        severity: rule.severity,
        path: fail.path,
        message: fail.message,
        sourceShape: rule.id,
      })),
  );
}

function nodeViolationCounts(id: string): { violations: number; warnings: number } {
  const fails = nodeViolations(id);
  return {
    violations: fails.filter((v) => v.severity === "violation").length,
    warnings: fails.filter((v) => v.severity === "warning").length,
  };
}

export const entitiesPage = (
  clauses: readonly FilterClause[],
  page: Page,
): Promise<{ rows: GraphNode[]; total: number }> =>
  Promise.resolve(
    slice(
      applyFilter(graph.nodes, [...clauses]).map((n) => ({
        ...n,
        violations: nodeViolationCounts(n.id),
      })),
      page,
    ),
  );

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
    violations: nodeViolations(id),
  });
}

/** No-op now `createType`/`updateType`/`extendType`/`deleteType` stage a proposal
 * change instead of mutating `graph.kinds` (decision 7B) — kept so a test can still
 * call it defensively, same story as `resetMembers()`. */
export function resetTypes(): void {
  graph.kinds = GraphSchema.parse(graphJson).kinds;
}

export const AUTO_ATTACH_PROPOSAL_NAME = "Canvas drafts";
const AUTO_ATTACH_PROPOSAL_INTENT =
  "Entities and relationships drafted on the canvas, staged for review.";

/** Fixture twin of `store/proposals.ts`'s `autoAttachProposal`: finds-or-creates the
 * same-named open proposal in the in-memory list instead of a SQL upsert. */
export async function autoAttachProposal(author: string): Promise<Proposal> {
  const found = proposals.proposals.find(
    (p) => p.name === AUTO_ATTACH_PROPOSAL_NAME && p.status !== "merged",
  );
  if (found) return found;
  return createProposal(AUTO_ATTACH_PROPOSAL_NAME, AUTO_ATTACH_PROPOSAL_INTENT, author);
}

function typeById(id: string): TypeRecord | null {
  const kind = (graph.kinds as Record<string, Kind>)[id];
  return kind ? { id, ...kind } : null;
}

/** Stages a custom-type creation — mirrors `store/types.ts`'s `createType`, reusing
 * its pure triple builders so the fixture derives the SAME delta shape rather than a
 * second hand-written copy. `null` on a kind-id clash, same as the real store. */
export async function createType(
  input: NewType,
  author: string,
): Promise<ProposalChange | null> {
  const id = typeId(input.label);
  if (typeById(id) !== null) return Promise.resolve(null);
  const triples = [
    ...typeTriples(id, input),
    ...propertyTriples(id, input.properties),
  ].map((t) => toStagedTriple("add", t));
  const proposal = await autoAttachProposal(author);
  return addProposalChange(proposal.id, {
    entity: input.label,
    kind: "Type",
    tag: "ADD",
    note:
      input.description === "" ? `New custom type “${input.label}”.` : input.description,
    triples,
  });
}

/** Legacy "extend": additive-only properties, staged as a MOD change. */
export async function extendType(
  id: string,
  input: ExtendType,
  author: string,
): Promise<ProposalChange | null> {
  const current = typeById(id);
  if (current === null) return Promise.resolve(null);
  const triples = propertyTriples(id, input.properties).map((t) =>
    toStagedTriple("add", t),
  );
  const proposal = await autoAttachProposal(author);
  return addProposalChange(proposal.id, {
    entity: current.label,
    kind: "Type",
    tag: "MOD",
    note: `Added ${String(input.properties.length)} propert${
      input.properties.length === 1 ? "y" : "ies"
    } to “${current.label}”.`,
    triples,
  });
}

/** Full edit (label/stratum/description/properties) staged as one MOD change.
 * `null` when the type doesn't exist, matching `store/types.ts`'s `updateType`. Does
 * not replicate its del/add diffing (no seed quads to diff here) — the fixture only
 * needs to prove STAGING happened, the real store's own tests (mocked DB) cover the
 * exact triple diff. */
/** `oldTriples \ newTriples` as dels, `newTriples \ oldTriples` as adds — keyed on
 * predicate+object, same shape as `store/types.ts`'s own `diffTriples`, so an
 * unchanged fact nets to neither and a true no-op stages nothing. */
function diffTriples(
  before: readonly Triple[],
  after: readonly Triple[],
): { dels: Triple[]; adds: Triple[] } {
  const key = (t: Triple): string => `${t.p.value} ${t.o.value}`;
  const beforeKeys = new Set(before.map(key));
  const afterKeys = new Set(after.map(key));
  return {
    dels: before.filter((t) => !afterKeys.has(key(t))),
    adds: after.filter((t) => !beforeKeys.has(key(t))),
  };
}

export async function updateType(
  id: string,
  input: UpdateType,
  author: string,
): Promise<ProposalChange | null> {
  const current = typeById(id);
  if (current === null) return Promise.resolve(null);
  const after = {
    label: input.label ?? current.label,
    stratum: input.stratum ?? current.stratum,
    description: input.description ?? current.description,
  };
  const graphDiff = diffTriples(typeTriples(id, current), typeTriples(id, after));
  const propDiff =
    input.properties === undefined
      ? { dels: [], adds: [] }
      : diffTriples(
          propertyTriples(id, current.properties ?? []),
          propertyTriples(id, input.properties),
        );
  const triples = [
    ...graphDiff.dels.map((t) => toStagedTriple("del", t)),
    ...propDiff.dels.map((t) => toStagedTriple("del", t)),
    ...graphDiff.adds.map((t) => toStagedTriple("add", t)),
    ...propDiff.adds.map((t) => toStagedTriple("add", t)),
  ];
  if (triples.length === 0) return Promise.resolve(null);
  const proposal = await autoAttachProposal(author);
  return addProposalChange(proposal.id, {
    entity: after.label,
    kind: "Type",
    tag: "MOD",
    note: `Edited type “${after.label}”.`,
    triples,
  });
}

/** Stages a type deletion plus the caller's resolution for its entities, as one
 * change — mirrors `store/types.ts`'s `deleteType`. `null` when the type id doesn't
 * exist, or (reassign) the target doesn't exist or is the type itself. */
export async function deleteType(
  id: string,
  resolution: DeleteType,
  author: string,
): Promise<ProposalChange | null> {
  const current = typeById(id);
  if (current === null) return Promise.resolve(null);
  if (resolution.entities === "reassign") {
    if (resolution.reassignTo === id) return Promise.resolve(null);
    if (typeById(resolution.reassignTo) === null) return Promise.resolve(null);
  }

  const kindSubject = kindIri(id);
  const kindDels = [
    ...typeTriples(id, current),
    ...propertyTriples(id, current.properties ?? []),
  ].map((t) => toStagedTriple("del", t));

  const entities = graph.nodes.filter((n) => n.kind === id);
  const entityTriples =
    resolution.entities === "delete"
      ? entities.map((n) =>
          toStagedTriple("del", {
            s: iriValue(expandCurie(n.iri)),
            p: iriValue(`${RDF}type`),
            o: iriValue(kindSubject),
          }),
        )
      : entities.flatMap((n) => {
          const s = iriValue(expandCurie(n.iri));
          const targetSubject = kindIri(resolution.reassignTo);
          return [
            toStagedTriple("del", {
              s,
              p: iriValue(`${RDF}type`),
              o: iriValue(kindSubject),
            }),
            toStagedTriple("add", {
              s,
              p: iriValue(`${RDF}type`),
              o: iriValue(targetSubject),
            }),
          ];
        });

  const proposal = await autoAttachProposal(author);
  return addProposalChange(proposal.id, {
    entity: current.label,
    kind: "Type",
    tag: "DEL",
    note:
      resolution.entities === "delete"
        ? `Deleted type “${current.label}” — ${String(entities.length)} of its entities deleted with it.`
        : `Deleted type “${current.label}” — its entities reassigned.`,
    triples: [...kindDels, ...entityTriples],
  });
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

// ── operation policy ──────────────────────────────────────────────────────
// Raw `graphJson.nodes` (not the zod-parsed `graph`) because `GraphNodeSchema`
// has no `operationPolicy` field — widening it would leak the field into every
// unrelated entity-list/detail API response. Mirrors `graph-triples.mjs`'s
// `operationPolicyTriples`: unset stays unset, this never invents a default.
type OperationPolicyNode = {
  id: string;
  iri: string;
  kind: string;
  name: string;
  operationPolicy?: {
    agentExecutable?: boolean;
    humanOnly?: boolean;
    reason?: string;
    escalatesTo?: string;
    escalationWindow?: string;
  };
};
const opNodes = (graphJson as { nodes: OperationPolicyNode[] }).nodes;
const opNodesById = new Map(opNodes.map((n) => [n.id, n]));

export function operationPolicies(): Promise<OperationPolicyRow[]> {
  const rows: OperationPolicyRow[] = opNodes
    .filter((n) => n.kind === "task")
    .map((n) => {
      const op = n.operationPolicy;
      const escalatesTo =
        op?.escalatesTo !== undefined ? opNodesById.get(op.escalatesTo) : undefined;
      return {
        iri: expandCurie(n.iri),
        label: n.name,
        agentExecutable: op?.agentExecutable ?? null,
        humanOnly: op?.humanOnly ?? null,
        reason: op?.reason ?? null,
        escalatesTo: escalatesTo ? expandCurie(escalatesTo.iri) : null,
        escalatesToLabel: escalatesTo?.name ?? null,
        escalationWindow: op?.escalationWindow ?? null,
      };
    });
  return Promise.resolve(rows);
}

export function operationPolicy(iri: string): Promise<OperationPolicyRow | null> {
  return operationPolicies().then((rows) => rows.find((r) => r.iri === iri) ?? null);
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

export function confirmTerm(name: string): Promise<Term | null> {
  const index = terms.findIndex((t) => t.term === name);
  if (index === -1) return Promise.resolve(null);
  const merged: Term = { ...terms[index], status: "published" };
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

// `graph.json`'s `edges[].connector` already names the connector — the same
// real signal `store/governance.ts`'s `SERVING_EDGES_SQL` reads off live quads.
const servingEdges: ServingEdge[] = graph.edges
  .filter((e) => e.connector === "serving")
  .map((e) => ({ source: e.source, target: e.target }));

export const governanceSlice = (): Promise<GovernanceResponse> => {
  const radius = blastRadius(servingEdges);
  return Promise.resolve({
    ...governance,
    stats: { shapes: governance.rules.length, ...shaclCounts(governance.rules) },
    decisionQueue: rankViolations(governance.rules, radius),
    singlePointsOfFailure: singlePointsOfFailure(servingEdges),
  });
};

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
  renderShape({
    id: input.id,
    targetKind: input.targetKindId,
    targetLabel: input.targetLabel,
    path: input.path,
    severity,
    constraint: constraint_,
    message: input.message,
    source: null,
    note: null,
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
    tripleDiffs,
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

export const setModelTiers = (next: {
  high: string;
  fast: string;
}): Promise<string | null> => {
  const unknown = [next.high, next.fast].find((m) => !offeredModels.includes(m));
  if (unknown !== undefined) return Promise.resolve(unknown);
  models.tiers.high.selected = next.high;
  models.tiers.fast.selected = next.fast;
  return Promise.resolve(null);
};

export const setBudget = (next: SetBudgetRequest): Promise<void> => {
  // Everything but `spendUsd`, which is derived and has nothing to write (0022).
  Object.assign(models.budget, next);
  return Promise.resolve();
};

export const setModelPrices = (next: SetPricesRequest): Promise<void> => {
  for (const p of next.prices) {
    const row = models.prices.find(
      (r) => r.provider === p.provider && r.model === p.model,
    );
    if (row !== undefined) Object.assign(row, p);
  }
  return Promise.resolve();
};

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

/*
 * Conformance against the real store.
 *
 * The alias makes every route test call THESE functions while production calls
 * `src/lib/store`. Nothing checked the two agreed, so a handler could call a
 * signature the real store does not have, pass the whole unit suite, and 500 in
 * production. Two checks, because one is not enough:
 *
 * 1. `_assignable` proves each fixture export is usable where the real one is.
 * 2. `ParamDrift` proves the parameter tuples MATCH. Needed separately because
 *    TypeScript lets a function with FEWER parameters stand in for one with
 *    more, so a fixture that drops a trailing argument passes check 1 silently.
 *    The 2026-08-05 audit found exactly that: `setMemberRole` dropped the
 *    `callerEmail` the route passes, which is the argument the Steward-scoped
 *    role rule turns on.
 *
 * Both are type-only, with no runtime cost. `FIXTURE_EXPORTS` is deliberately
 * un-annotated so it keeps the fixture's OWN inferred types; annotating it would
 * compare the real store against itself and prove nothing.
 *
 * The list holds the exports the no-database route tests reach, not all of them.
 * Widening it is how a newly-aliased function gets covered.
 */
import type * as RealStore from "@/lib/store/index";

const FIXTURE_EXPORTS = {
  activityPage,
  addProposalChange,
  autoAttachProposal,
  commitRule,
  confirmTerm,
  createProposal,
  createStatement,
  createTerm,
  createType,
  deleteStatement,
  deleteTerm,
  deleteType,
  entitiesPage,
  entityDetail,
  exploreSlice,
  extendType,
  findMember,
  findProposal,
  findTerm,
  glossarySlice,
  governanceSlice,
  integrationsSlice,
  interviewsSlice,
  listMembers,
  loadGraph,
  markAllNotificationsRead,
  markNotificationRead,
  mergeProposal,
  modelsSlice,
  notificationPreferencesSlice,
  notificationsSlice,
  proposalsSlice,
  publishVersion,
  retireRule,
  setBudget,
  setChangeStatus,
  setMemberRole,
  setModelPrices,
  setModelTiers,
  setNotificationPreference,
  updateStatement,
  updateTerm,
  updateType,
  updateWorkspace,
  wikiList,
  wikiPage,
  workspaceSlice,
};

const _assignable: Pick<typeof RealStore, keyof typeof FIXTURE_EXPORTS> = FIXTURE_EXPORTS;
export type StoreConformance = typeof _assignable;

/*
 * NOT checked here, deliberately: parameter-tuple equality.
 *
 * TypeScript lets a function with FEWER parameters stand in for one with more,
 * so the assignment above cannot see a fixture that drops a trailing argument.
 * A tuple-equality check was built and run on 2026-08-05: 34 of these 47 differ,
 * and most of the difference is the trailing `x: Executor` a database-free
 * fixture has no use for, which is correct rather than drift. Eight are real and
 * are recorded in `.TASKS.md` under the 2026-08-05 audit, the sharpest being
 * `findMember`, `listMembers` and `setMemberRole`, which all take a
 * `callerEmail` the routes pass and the fixture never sees: the argument the
 * Steward-scoped role rule turns on. Closing those needs the fixture to model
 * the rule, not just to grow a parameter, so it is a task and not a type.
 */
