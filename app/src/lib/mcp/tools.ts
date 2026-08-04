/**
 * Tool registration — one `McpServer` per request (stateless, .SPEC.md §5), built
 * fresh for each `AgentPrincipal` so every handler closes over the CALLING token's
 * snapshotted role with no risk of one request's principal leaking into another's.
 *
 * Descriptions are copied VERBATIM from `prompts/mcp.tools.md` — that file is read
 * by the calling model, not ours, and is not this module's to paraphrase.
 *
 * WRITE TOOLS. Every one checks `can(principal.role, permission)` itself (McpServer
 * has no route-table concept) and records provenance by going through
 * `addProposalChange`/`openProposal`, whose own SQL already writes
 * `prov:actedOnBehalfOf` the proposal's author (`store/proposals.ts`'s `stage`). What
 * this module controls is WHO that author is: `open_proposal` sets it to the minting
 * human's name, so every subsequent change on that branch is attributed correctly
 * with no extra provenance call here. There is deliberately no merge tool — see the
 * note at the bottom of this file.
 */
import { z } from "zod";
import { namedNode } from "oxigraph";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { can } from "../auth/access";
import { getPool, type Executor } from "../db/pool";
import {
  addProposalChange,
  entityIrisFor,
  findProposal,
  findTerm,
  operationPolicy,
  wikiPage,
} from "../store";
import { blockingViolations, touchedNodes } from "../store/merge";
import { checkQuery, guardedQuery } from "../sparql/guarded";
import { loadDeltaView } from "../sparql/branch";
import { getReport, validateGraph } from "../shacl";
import { getStore } from "../sparql/store";
import { MAIN_GRAPH, RDF, toTriple } from "../store/triples";
import { StagedTripleSchema, type NewChange } from "../schemas/proposals";

import { formatViolations, lintProse } from "../prose/validate";

import { OWL_RL_RULES } from "../reason/owlrl";
import { runFixpoint, type FiredFact } from "../reason/fixpoint";
import { startDerivationRun } from "../reason/run";
import { latestDerivations, listAxioms, loadRules, ruleBodies } from "../reason/store";

import type { AgentPrincipal } from "./tokens";
import { getUserName } from "./tokens";
import { openProposal } from "./open-proposal";
import { getEntityByIri, neighborhood, search } from "./store";

const text = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
});

const refused = (detail: string): CallToolResult => ({
  content: [{ type: "text", text: detail }],
  isError: true,
});

/** `MIN_RANK` names the permission a role needs; this is the same "refuse, don't throw" shape every write tool uses. */
function requireRole(
  principal: AgentPrincipal,
  permission: Parameters<typeof can>[1],
): string | null {
  if (can(principal.role, permission)) return null;
  return `Refused: role '${principal.role}' does not hold '${permission}'.`;
}

/** A fired fact reduced to plain JSON — `FiredFact.quad` is an oxigraph `Quad`
 *  (not itself JSON-serialisable the way a caller wants) and `premises` is a
 *  `Map`, which `JSON.stringify` renders as `{}`. */
function serializeFired(f: FiredFact): {
  axiomIri: string;
  iteration: number;
  s: string;
  p: string;
  o: string;
} {
  return {
    axiomIri: f.axiomIri,
    iteration: f.iteration,
    s: f.quad.subject.value,
    p: f.quad.predicate.value,
    o: f.quad.object.value,
  };
}

const ChangeInputSchema = z.object({
  entity: z.string().min(1),
  kind: z.string().min(1),
  note: z.string().min(1),
  triples: z.array(StagedTripleSchema).min(1).max(200),
});

/**
 * Builds one `McpServer` wired to `principal` and `x` (a pool by default; tests pass
 * a rolled-back transaction). Fresh per request — see the module comment.
 */
export function buildMcpServer(
  principal: AgentPrincipal,
  x: Executor = getPool(),
): McpServer {
  const server = new McpServer({ name: "weave-mcp", version: "1.0.0" });

  server.registerTool(
    "search",
    {
      description:
        "Hybrid (keyword + semantic) search over entities and wiki pages.\n" +
        "Returns typed hits with IRIs. Start here when you don't know an IRI.",
      inputSchema: { query: z.string().min(1) },
    },
    async ({ query }) => text(await search(query, x)),
  );

  server.registerTool(
    "get_entity",
    {
      description:
        "One entity by IRI: label, kind, description, typed relations\n" +
        "(each with its rationale where recorded), glossary terms, wiki link.",
      inputSchema: { iri: z.string().min(1) },
    },
    async ({ iri }) => {
      const detail = await getEntityByIri(iri, x);
      return detail === null ? refused(`No entity at '${iri}'.`) : text(detail);
    },
  );

  server.registerTool(
    "get_wiki_page",
    {
      description: "One wiki page by path: markdown body + frontmatter.",
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => {
      const page = await wikiPage(path, x);
      return page === null ? refused(`No wiki page at '${path}'.`) : text(page);
    },
  );

  server.registerTool(
    "neighborhood",
    {
      description:
        'Entities within N hops of an IRI, optionally filtered by\nconnector type. The programmatic "Search Around".',
      inputSchema: {
        iri: z.string().min(1),
        hops: z.number().int().min(1).max(2),
        connector: z.string().optional(),
      },
    },
    async ({ iri, hops, connector }) => {
      const result = await neighborhood(iri, hops, connector, x);
      return result === null ? refused(`No entity at '${iri}'.`) : text(result);
    },
  );

  server.registerTool(
    "operation_policy",
    {
      description:
        "May an agent run this task unsupervised? By IRI: agentExecutable,\n" +
        "humanOnly, the reason when human-only, and who to escalate to and in\n" +
        "what window.",
      inputSchema: { iri: z.string().min(1) },
    },
    async ({ iri }) => {
      const policy = await operationPolicy(iri, x);
      if (policy === null) return refused(`No task at '${iri}'.`);
      const { agentExecutable, humanOnly, reason, escalatesTo, escalationWindow } =
        policy;
      return text({ agentExecutable, humanOnly, reason, escalatesTo, escalationWindow });
    },
  );

  server.registerTool(
    "glossary_lookup",
    {
      description:
        "What a term means here: skos:prefLabel, definition, alt labels,\n" +
        "broader/narrower terms, and the entities it describes.",
      inputSchema: { term: z.string().min(1) },
    },
    async ({ term }) => {
      const found = await findTerm(term, x);
      if (found === null) return refused(`No glossary term '${term}'.`);
      const describes = await entityIrisFor(found.entities, x);
      return text({
        prefLabel: found.term,
        definition: found.definition,
        altLabels: found.aka,
        broader: found.broader,
        narrower: found.narrower,
        describes,
      });
    },
  );

  server.registerTool(
    "sparql",
    {
      description:
        "Read-only SPARQL 1.1 (SELECT/ASK/CONSTRUCT/DESCRIBE). SERVICE is\n" +
        "blocked; queries have a time budget and a row cap.",
      inputSchema: { query: z.string().min(1).max(4000) },
    },
    async ({ query }) => {
      const checked = checkQuery(query);
      if (!checked.ok) return refused(checked.detail);
      try {
        return text(await guardedQuery(query, checked.form));
      } catch (err) {
        return refused(err instanceof Error ? err.message : "query failed");
      }
    },
  );

  server.registerTool(
    "validate",
    {
      description:
        "Run SHACL over a graph (main or a proposal branch). Returns the\n" +
        "validation report: violations block merges, warnings don't.",
      inputSchema: { graph: z.string().optional() },
    },
    async ({ graph }) => {
      const target = graph ?? MAIN_GRAPH;
      // Main is cached (`getReport`); a branch is validated directly, uncached — the
      // same split `store/merge.ts` makes, for the same reason: a cache keyed by graph
      // IRI would answer a branch's very first check with an empty/stale entry.
      if (target === MAIN_GRAPH) return text(await getReport(x, getStore(), target));
      try {
        return text(await validateGraph(x, getStore(), target));
      } catch (err) {
        return refused(
          err instanceof Error ? err.message : `cannot validate '${target}'`,
        );
      }
    },
  );

  server.registerTool(
    "open_proposal",
    {
      description: "Open a proposal branch for staged changes. Returns its id.",
      inputSchema: { title: z.string().min(1), intent: z.string().min(1) },
    },
    async ({ title, intent }) => {
      const denial = requireRole(principal, "graph:stage");
      if (denial !== null) return refused(denial);
      const authorName = await getUserName(principal.userId, x);
      return text(await openProposal(title, intent, authorName, x));
    },
  );

  server.registerTool(
    "propose_mutations",
    {
      description:
        "Stage triples (adds and retractions) on a proposal\n" +
        "branch. They are REVIEWED BY A HUMAN before any merge; nothing you stage takes\n" +
        "effect until then. Provide a clear note per change: a human reads it.",
      inputSchema: {
        proposalId: z.string().min(1),
        changes: z.array(ChangeInputSchema).min(1),
      },
    },
    async ({ proposalId, changes }) => {
      const denial = requireRole(principal, "graph:stage");
      if (denial !== null) return refused(denial);
      const proposal = await findProposal(proposalId, x);
      if (proposal === null) return refused(`No proposal '${proposalId}'.`);
      const staged = [];
      for (const change of changes) {
        const newChange: NewChange = { ...change, tag: "ADD" };
        staged.push(await addProposalChange(proposalId, newChange, x));
      }
      return text({ proposalId, staged });
    },
  );

  server.registerTool(
    "write_wiki_page",
    {
      description:
        "Stage a wiki page create/update on a proposal branch.\nSame review rule.",
      inputSchema: {
        proposalId: z.string().min(1),
        path: z.string().min(1),
        markdown: z.string().min(1),
        note: z.string().min(1),
      },
    },
    async ({ proposalId, path, markdown, note }) => {
      const denial = requireRole(principal, "graph:stage");
      if (denial !== null) return refused(denial);
      const proposal = await findProposal(proposalId, x);
      if (proposal === null) return refused(`No proposal '${proposalId}'.`);
      // ponytail: PAGE changes carry ONE text field (store/proposals.ts's `note`
      // column is the whole payload — see interviews/engine.ts's `finishSession`,
      // which stages markdown the same way). The tool's own review `note` rides
      // along as a leading HTML comment rather than a second field the schema has
      // no slot for; upgrade path is a dedicated payload member if PAGE changes ever
      // need more structure.
      const staged = await addProposalChange(
        proposalId,
        {
          entity: path,
          kind: "Wiki page",
          tag: "PAGE",
          note: `<!-- ${note} -->\n\n${markdown}`,
        },
        x,
      );
      if (staged === null) return refused(`No proposal '${proposalId}'.`);
      // Advisory, not a gate: the page is staged either way (humans review the
      // merge), but the caller gets the prose-style report so it can restage a
      // cleaner draft — docs/standards/prose-style.md.
      const prose = lintProse(markdown, path);
      return text(
        prose.length === 0
          ? staged
          : { ...staged, proseAdvisory: formatViolations(prose) },
      );
    },
  );

  server.registerTool(
    "list_axioms",
    {
      description:
        "The stored axiom registry (checks, derivations, vocabulary),\n" +
        "optionally filtered by kind/enabled. Each derivation axiom carries its\n" +
        "rule body text.",
      inputSchema: {
        kind: z.enum(["check", "derivation", "vocabulary"]).optional(),
        enabled: z.boolean().optional(),
      },
    },
    async ({ kind, enabled }) => {
      const axioms = await listAxioms({ kind, enabled }, x);
      const bodies = await ruleBodies(x);
      return text(axioms.map((a) => ({ ...a, body: bodies.get(a.iri) ?? null })));
    },
  );

  server.registerTool(
    "constraints_for",
    {
      description:
        "What constrains one entity: its rdf:type classes, the SHACL\n" +
        "checks currently failing against it, and which axioms derived a fact about\n" +
        "it in the most recent completed derivation run.",
      inputSchema: { iri: z.string().min(1) },
    },
    async ({ iri }) => {
      const classes = getStore()
        .match(namedNode(iri), namedNode(`${RDF}type`), null, namedNode(MAIN_GRAPH))
        .map((q) => q.object.value);
      const { report } = await getReport(x, getStore(), MAIN_GRAPH);
      // ponytail: one entry per FAILING shape, `satisfied` always false. A true
      // pass/fail per targeting shape needs each shape's own target query
      // re-run for this one focus node — machinery `shacl/validate.ts` owns
      // internally and does not expose at that grain. Ceiling: a caller cannot
      // tell "not targeted" from "not yet checked" for a shape absent here.
      // Upgrade path: export a per-node target check from shacl/applicability.ts.
      const checks = report.results
        .filter((r) => r.focusNode === iri)
        .map((r) => ({
          axiom: r.sourceShape,
          severity: r.resultSeverity,
          path: r.resultPath,
          message: r.resultMessage,
          satisfied: false,
        }));
      const derivations = await latestDerivations(iri, x);
      return text({ classes, checks, derivations });
    },
  );

  server.registerTool(
    "may_i",
    {
      description:
        "The merge gate, read-only: would this change validate, and what\n" +
        "would it derive? Runs the same before/after SHACL diff `blockingViolations`\n" +
        "uses at merge, then reasons over the after-view. WRITES NOTHING: this is\n" +
        "data, not a runtime firewall; the merge gate itself still runs at merge time.",
      inputSchema: { changes: z.array(StagedTripleSchema).min(1).max(200) },
    },
    async ({ changes }) => {
      const delta = {
        adds: changes.filter((c) => c.op === "add").map(toTriple),
        dels: changes.filter((c) => c.op === "del").map(toTriple),
      };
      const before = await validateGraph(
        x,
        await loadDeltaView(x, { adds: [], dels: [] }, MAIN_GRAPH),
        MAIN_GRAPH,
      );
      const afterStore = await loadDeltaView(x, delta, MAIN_GRAPH);
      const after = await validateGraph(x, afterStore, MAIN_GRAPH);
      const touched = touchedNodes([...delta.adds, ...delta.dels]);
      const blocking = blockingViolations(before, after, touched);
      const warnings = after.results.filter((r) => r.resultSeverity === "Warning");
      const { rules } = await loadRules(x);
      const fired = runFixpoint(afterStore, MAIN_GRAPH, [
        ...OWL_RL_RULES,
        ...rules,
      ]).fired;
      return text({
        allowed: blocking.length === 0,
        blocking,
        warnings,
        wouldDerive: fired.slice(0, 50).map(serializeFired),
      });
    },
  );

  server.registerTool(
    "run_derivation",
    {
      description:
        "Run the OWL 2 RL fixed-point reasoner over a graph (default the\n" +
        "main graph) as a background job. Returns the run id; poll it, or check the\n" +
        "runs page. Derived facts land in derived_fact and, for a main-graph run,\n" +
        "urn:weave:graph:derived, never urn:weave:graph:main directly.",
      inputSchema: { graph: z.string().optional() },
    },
    async ({ graph }) => {
      const denial = requireRole(principal, "graph:stage");
      if (denial !== null) return refused(denial);
      const authorName = await getUserName(principal.userId, x);
      const runId = await startDerivationRun(graph ?? MAIN_GRAPH, authorName);
      return text({ runId, status: "running" });
    },
  );

  // No merge tool, deliberately (decided 2026-07-30): agents stage, humans merge.
  // A model merging the proposal it just staged is self-approval — the exact move
  // the pre-P5 council named as killing the product's argument, and the merge
  // would have been attributed to the human as their own act.

  return server;
}
