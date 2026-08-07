/**
 * THE GRAPH TOOL REGISTRY — one implementation per tool, two exposures.
 *
 * These bodies used to live inline in `src/lib/mcp/tools.ts`, where only an
 * external MCP client could reach them. They are lifted here so the app's own
 * model calls can call the SAME code: `src/lib/mcp/tools.ts` is now a thin
 * `McpServer` adapter over this record, and `src/lib/ai/tools.ts` is the
 * thin model-facing adapter. Neither owns a second copy of a tool body.
 *
 * Descriptions are copied VERBATIM from `prompts/mcp.tools.md` — that file is read
 * by the calling model, not ours, and is not this module's to paraphrase.
 *
 * WRITE TOOLS. Every one declares `access: "write"` and the permission it costs;
 * `runTool` checks it before the body runs (an `McpServer` has no route-table
 * concept). Provenance comes from going through `addProposalChange`/`openProposal`,
 * whose own SQL already writes `prov:actedOnBehalfOf` the proposal's author
 * (`store/proposals.ts`'s `stage`). What this module controls is WHO that author
 * is: `open_proposal` sets it to the minting human's name, so every subsequent
 * change on that branch is attributed correctly with no extra provenance call here.
 * There is deliberately no merge tool — see the note at the bottom of this file.
 *
 * READ VS WRITE IS DECLARED, NOT INFERRED. `access` is a required field, so adding
 * a tool forces the author to answer "may a model call this?" rather than inherit
 * an answer. `src/lib/ai/tools.ts` offers the model the `"read"` half only: §4's
 * "every AI-derived change stages as a proposal, never auto-merged" is a rule, and
 * the surfaces that stage proposals already have their own reviewed path.
 */
import { z } from "zod";
import { namedNode } from "oxigraph";

import { can, type Permission } from "../auth/access";
import type { Executor } from "../db/pool";
import { matchQuads } from "../db/quads";
import type { Term } from "../db/terms";
import {
  addProposalChange,
  bindCode,
  entityIrisFor,
  findProposal,
  findTerm,
  operationPolicy,
  provenanceForAxiom,
  wikiPage,
} from "../store";
import { checkQuery, guardedQuery } from "../sparql/guarded";
import { getReport, loadPolicyStore, parseShapes, validateGraph } from "../shacl";
import { getStore } from "../sparql/store";
import { loadGraph } from "../store/graph";
import { MAIN_GRAPH, RDF, toTriple } from "../store/triples";
import { lookupDefined } from "../store/resolve";
import { W } from "../iri";
import { StagedTripleSchema, type NewChange } from "../schemas/proposals";
import { formatViolations, lintProse } from "../prose/validate";
import { blockingViolations, touchedNodes } from "../store/merge";
import { loadDeltaView } from "../sparql/branch";
import { OWL_RL_RULES } from "../reason/owlrl";
import { runFixpoint, type FiredFact } from "../reason/fixpoint";
import { compileAxiom } from "../policy/cedar";
import { applyRun } from "../reason/apply";
import { proofTree } from "../reason/justify";
import { renderProof } from "../reason/proofView";
import { startDerivationRun } from "../reason/run";
import {
  findLatestDerivedFact,
  getAxiom,
  getRunWithFacts,
  latestDerivations,
  listAxioms,
  loadRules,
  ruleBodies,
} from "../reason/store";
import { runQuestions } from "../store/competency";
import type { AgentPrincipal } from "../mcp/tokens";
import { getUserName } from "../mcp/tokens";
import { openProposal } from "../mcp/open-proposal";
import { getEntityByIri, neighborhood, search } from "../mcp/store";

/**
 * Who is calling, and on what connection. `principal` is `null` for a caller with
 * no identity at all — a pg-boss job, say. `runTool` refuses those rather than
 * running them as nobody; see the note there.
 */
export interface ToolContext {
  principal: AgentPrincipal | null;
  x: Executor;
}

/** What a tool body sees: `runTool` has already refused the identity-less caller. */
export interface AuthedContext extends ToolContext {
  principal: AgentPrincipal;
}

/**
 * Why a tool refused, in a word a caller can branch on, mapped to whether the
 * SAME call could ever succeed later.
 *
 * A refusal used to be one prose sentence. An external agent could only regex it,
 * so every refusal read alike: "you asked for something that isn't there", "you
 * are not allowed", and "the engine fell over" all arrived as text in an `isError`
 * block. `retryable` is the distinction that actually changes what a caller does
 * next — retry the same call, or stop and ask for something else.
 */
export const REFUSAL_CODES = {
  /** Nothing at that IRI/path/id. A different argument might work; this one won't. */
  not_found: false,
  /** The caller's role does not hold the permission. Waiting changes nothing. */
  forbidden: false,
  /** The arguments parsed but the request is malformed or out of policy. */
  invalid_argument: false,
  /** The call is well-formed but this build cannot answer it. */
  unsupported: false,
  /** No caller identity at all — the call must be remade under a principal. */
  no_identity: false,
  /** Transient: a timeout, a busy engine. The same call may succeed later. */
  unavailable: true,
} as const;

export type RefusalCode = keyof typeof REFUSAL_CODES;

/** A tool body's answer: a value to serialise, or a refusal a caller can read AND branch on. */
export type ToolResult =
  | { ok: true; value: unknown }
  | { ok: false; detail: string; code: RefusalCode; retryable: boolean };

/** May a model call this tool? Declared per tool, never defaulted. */
export type ToolAccess = "read" | "write";

const ok = (value: unknown): ToolResult => ({ ok: true, value });
const no = (detail: string, code: RefusalCode): ToolResult => ({
  ok: false,
  detail,
  code,
  retryable: REFUSAL_CODES[code],
});

/**
 * Identity-erased view of a tool, for the two adapters that iterate the record.
 * `run` takes `never` so that a body typed against its OWN argument shape is still
 * assignable here (a parameter is contravariant, and `never` is assignable to every
 * shape). `runTool` casts once, after the caller has parsed against `inputSchema`.
 *
 * DISCRIMINATED ON `access` (council remediation T8, defect 1): a "read" tool may
 * cost `null` (any authenticated caller), but a "write" tool MUST name a
 * `Permission` — a write tool with no permission would be reachable, over MCP, by
 * any caller with a valid token at all, which is the "write reachable over the
 * wire with no stronger check" gap the council found. Before this, only
 * `ai/tools.ts`'s `assertModelTool` ever looked at `access`; `mcp/tools.ts`
 * registered every entry blind and trusted `runTool`'s permission check alone —
 * fine as long as every write tool happened to declare one, enforced nowhere. The
 * union makes "happened to" a compile error, and `runTool` (below) re-checks it at
 * runtime for the one caller that can still construct a bad `AnyTool` around the
 * type system.
 */
export type AnyTool =
  | {
      description: string;
      access: "read";
      permission: Permission | null;
      inputSchema: z.ZodRawShape;
      run: (args: never, ctx: AuthedContext) => Promise<ToolResult>;
    }
  | {
      description: string;
      access: "write";
      permission: Permission;
      inputSchema: z.ZodRawShape;
      run: (args: never, ctx: AuthedContext) => Promise<ToolResult>;
    };

/** Identity function: it exists only to infer `run`'s argument type from `inputSchema`. */
function tool<S extends z.ZodRawShape>(
  def: (
    | { access: "read"; permission: Permission | null }
    | { access: "write"; permission: Permission }
  ) & {
    description: string;
    inputSchema: S;
    run: (args: z.infer<z.ZodObject<S>>, ctx: AuthedContext) => Promise<ToolResult>;
  },
): typeof def {
  return def;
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

export const GRAPH_TOOLS = {
  search: tool({
    description:
      "Keyword search over entity labels, relation rationales, glossary\n" +
      "terms and wiki paragraphs. Exact words only, no semantic matching:\n" +
      "if a query returns nothing, try the house word for the thing.\n" +
      "Returns typed hits with IRIs. Start here when you don't know an IRI.",
    access: "read",
    permission: null,
    inputSchema: { query: z.string().min(1) },
    run: async ({ query }, { x }) => ok(await search(query, x)),
  }),

  get_entity: tool({
    description:
      "One entity by IRI: label, kind, description, typed relations\n" +
      "(each with its rationale where recorded), glossary terms, wiki link.",
    access: "read",
    permission: null,
    inputSchema: { iri: z.string().min(1) },
    run: async ({ iri }, { x }) => {
      const detail = await getEntityByIri(iri, x);
      return detail === null ? no(`No entity at '${iri}'.`, "not_found") : ok(detail);
    },
  }),

  get_wiki_page: tool({
    description: "One wiki page by path: markdown body + frontmatter.",
    access: "read",
    permission: null,
    inputSchema: { path: z.string().min(1) },
    run: async ({ path }, { x }) => {
      const page = await wikiPage(path, x);
      return page === null ? no(`No wiki page at '${path}'.`, "not_found") : ok(page);
    },
  }),

  neighborhood: tool({
    description:
      'Entities within N hops of an IRI, optionally filtered by\nconnector type. The programmatic "Search Around".',
    access: "read",
    permission: null,
    inputSchema: {
      iri: z.string().min(1),
      hops: z.number().int().min(1).max(2),
      connector: z.string().optional(),
    },
    run: async ({ iri, hops, connector }, { x }) => {
      const result = await neighborhood(iri, hops, connector, x);
      return result === null ? no(`No entity at '${iri}'.`, "not_found") : ok(result);
    },
  }),

  operation_policy: tool({
    description:
      "May an agent run this task unsupervised? By IRI: agentExecutable,\n" +
      "humanOnly, the reason when human-only, and who to escalate to and in\n" +
      "what window.",
    access: "read",
    permission: null,
    inputSchema: { iri: z.string().min(1) },
    run: async ({ iri }, { x }) => {
      const policy = await operationPolicy(iri, x);
      if (policy === null) return no(`No task at '${iri}'.`, "not_found");
      const { agentExecutable, humanOnly, reason, escalatesTo, escalationWindow } =
        policy;
      return ok({ agentExecutable, humanOnly, reason, escalatesTo, escalationWindow });
    },
  }),

  glossary_lookup: tool({
    description:
      "What a term means here: skos:prefLabel, definition, alt labels,\n" +
      "broader/narrower terms, and the entities it describes.",
    access: "read",
    permission: null,
    inputSchema: { term: z.string().min(1) },
    run: async ({ term }, { x }) => {
      const found = await findTerm(term, x);
      if (found === null) return no(`No glossary term '${term}'.`, "not_found");
      const describes = await entityIrisFor(found.entities, x);
      return ok({
        prefLabel: found.term,
        definition: found.definition,
        altLabels: found.aka,
        broader: found.broader,
        narrower: found.narrower,
        describes,
      });
    },
  }),

  bind_code: tool({
    description:
      "Which entities is this file bound to? Exact weave:path match first,\n" +
      "then suffix match. Chain the returned IRIs into constraints_for.",
    access: "read",
    permission: null,
    inputSchema: { path: z.string().min(1) },
    run: async ({ path }, { x }) => ok({ entities: await bindCode(path, x) }),
  }),

  sparql: tool({
    description:
      "Read-only SPARQL 1.1 (SELECT/ASK/CONSTRUCT/DESCRIBE). SERVICE is\n" +
      "blocked; queries have a time budget and a row cap.\n" +
      "ALL INSTANCE DATA LIVES IN A NAMED GRAPH: wrap every pattern in\n" +
      "GRAPH <urn:weave:graph:main> { ... }. A query over the default graph\n" +
      "parses, runs and returns nothing, which is not the same answer as\n" +
      "'the business has no data'.",
    access: "read",
    permission: null,
    inputSchema: { query: z.string().min(1).max(4000) },
    // A model-issued query reaches `checkQuery`/`guardedQuery` by the SAME two lines
    // an external MCP query does, because there is only one body: the read-form
    // allowlist, the SERVICE refusal, the forked worker and its time budget all
    // apply identically. Nothing here can reach the write path (.claude/rules/sparql.md).
    run: async ({ query }) => {
      const checked = checkQuery(query);
      if (!checked.ok) return no(checked.detail, "invalid_argument");
      try {
        return ok(await guardedQuery(query, checked.form));
      } catch (err) {
        return no(err instanceof Error ? err.message : "query failed", "unavailable");
      }
    },
  }),

  validate: tool({
    description:
      "Run SHACL over a graph (main or a proposal branch). Returns the\n" +
      "validation report: violations block merges, warnings don't.",
    access: "read",
    permission: null,
    inputSchema: { graph: z.string().optional() },
    run: async ({ graph }, { x }) => {
      const target = graph ?? MAIN_GRAPH;
      // Main is cached (`getReport`); a branch is validated directly, uncached — the
      // same split `store/merge.ts` makes, for the same reason: a cache keyed by graph
      // IRI would answer a branch's very first check with an empty/stale entry.
      if (target === MAIN_GRAPH) return ok(await getReport(x, getStore(), target));
      try {
        return ok(await validateGraph(x, getStore(), target));
      } catch (err) {
        return no(
          err instanceof Error ? err.message : `cannot validate '${target}'`,
          "unavailable",
        );
      }
    },
  }),

  open_proposal: tool({
    description: "Open a proposal branch for staged changes. Returns its id.",
    access: "write",
    permission: "graph:stage",
    inputSchema: { title: z.string().min(1), intent: z.string().min(1) },
    run: async ({ title, intent }, { principal, x }) => {
      const authorName = await getUserName(principal.userId, x);
      return ok(await openProposal(title, intent, authorName, x));
    },
  }),

  propose_mutations: tool({
    description:
      "Stage triples (adds and retractions) on a proposal\n" +
      "branch. They are REVIEWED BY A HUMAN before any merge; nothing you stage takes\n" +
      "effect until then. Provide a clear note per change: a human reads it.",
    access: "write",
    permission: "graph:stage",
    inputSchema: {
      proposalId: z.string().min(1),
      changes: z.array(ChangeInputSchema).min(1),
    },
    run: async ({ proposalId, changes }, { x }) => {
      const proposal = await findProposal(proposalId, x);
      if (proposal === null) return no(`No proposal '${proposalId}'.`, "not_found");
      /*
       * Ontology-bounded, the same rule ingest and interviews already apply
       * (§11.3: a claim naming a kind the ontology does not define is refused,
       * "propose the type first"). This is the surface EXTERNAL agents write
       * through, and it was the one path that skipped the check, so a model could
       * stage a proposal full of invented kinds for a human to wade through. The
       * proposal grammar still contains the damage; this keeps the review queue
       * worth reading, which is the resource the whole design is protecting.
       */
      for (const change of changes) {
        if ((await lookupDefined(x, change.kind, `${W}kindId`)) === null) {
          return no(
            `'${change.kind}' is not a kind this ontology defines — propose the type first.`,
            "invalid_argument",
          );
        }
      }
      const staged = [];
      for (const change of changes) {
        const newChange: NewChange = { ...change, tag: "ADD" };
        staged.push(await addProposalChange(proposalId, newChange, x));
      }
      return ok({ proposalId, staged });
    },
  }),

  write_wiki_page: tool({
    description:
      "Stage a wiki page create/update on a proposal branch.\nSame review rule.",
    access: "write",
    permission: "graph:stage",
    inputSchema: {
      proposalId: z.string().min(1),
      path: z.string().min(1),
      markdown: z.string().min(1),
      note: z.string().min(1),
    },
    run: async ({ proposalId, path, markdown, note }, { x }) => {
      const proposal = await findProposal(proposalId, x);
      if (proposal === null) return no(`No proposal '${proposalId}'.`, "not_found");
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
      if (staged === null) return no(`No proposal '${proposalId}'.`, "not_found");
      // Advisory, not a gate: the page is staged either way (humans review the
      // merge), but the caller gets the prose-style report so it can restage a
      // cleaner draft — docs/standards/prose-style.md.
      const prose = lintProse(markdown, path);
      return ok(
        prose.length === 0
          ? staged
          : { ...staged, proseAdvisory: formatViolations(prose) },
      );
    },
  }),

  list_axioms: tool({
    description:
      "The stored axiom registry (checks, derivations, vocabulary),\n" +
      "optionally filtered by kind/enabled. Each derivation axiom carries its\n" +
      "rule body text.",
    access: "read",
    permission: null,
    inputSchema: {
      kind: z.enum(["check", "derivation", "vocabulary"]).optional(),
      enabled: z.boolean().optional(),
    },
    run: async ({ kind, enabled }, { x }) => {
      const axioms = await listAxioms({ kind, enabled }, x);
      const bodies = await ruleBodies(x);
      return ok(axioms.map((a) => ({ ...a, body: bodies.get(a.iri) ?? null })));
    },
  }),

  competency_check: tool({
    description:
      "Runs every enabled competency question against the main graph and\n" +
      "reports which ones the model\n" +
      "cannot yet answer. A question naming a type/property/entity IRI the\n" +
      "model has no word for is reported inert, not failing — a different gap\n" +
      "from one that ran and found nothing. Pass `id` to check a single\n" +
      "question instead of the whole set.",
    access: "read",
    permission: null,
    inputSchema: { id: z.string().optional() },
    run: async ({ id }, { x }) => {
      const { passed, total, results } = await runQuestions(x);
      const scoped = id === undefined ? results : results.filter((r) => r.id === id);
      const failures = scoped
        .filter((r) => !r.passed)
        .map((r) => ({
          question: r.question,
          inert: r.inert,
          expected: r.expected,
          got: r.got,
        }));
      return ok({ passed, total, failures });
    },
  }),

  constraints_for: tool({
    description:
      "What constrains one entity: its rdf:type classes, the SHACL\n" +
      "checks currently failing against it, and which axioms derived a fact about\n" +
      "it in the most recent completed derivation run.",
    access: "read",
    permission: null,
    inputSchema: { iri: z.string().min(1) },
    run: async ({ iri }, { x }) => {
      const classes = getStore()
        .match(namedNode(iri), namedNode(`${RDF}type`), null, namedNode(MAIN_GRAPH))
        .map((q) => q.object.value);
      const { report } = await getReport(x, getStore(), MAIN_GRAPH);
      // ponytail: one entry per FAILING shape. There is no `satisfied` field,
      // deliberately: it was hardcoded `false` on every entry, so "checked and
      // passed" could not be expressed at all and a caller reading the field
      // learned nothing it did not already know from the entry existing. A true
      // pass/fail per targeting shape needs each shape's own target query re-run
      // for this one focus node — machinery `shacl/validate.ts` owns internally
      // and does not expose at that grain. Ceiling: a caller still cannot tell
      // "not targeted" from "not yet checked" for a shape absent here.
      // Upgrade path: export a per-node target check from shacl/applicability.ts
      // and bring the field back meaning something.
      const checks = report.results
        .filter((r) => r.focusNode === iri)
        .map((r) => ({
          axiom: r.sourceShape,
          severity: r.resultSeverity,
          path: r.resultPath,
          message: r.resultMessage,
        }));
      const derivations = await latestDerivations(iri, x);
      return ok({ classes, checks, derivations });
    },
  }),

  compile_policy: tool({
    description:
      "One axiom as an enforceable Cedar policy, with provenance comments\n" +
      "naming the source document, section and quoted sentence. Compiles\n" +
      "sh:hasValue / sh:minCount checks only; refuses other shapes by name.",
    // READ: a rendering pass over an axiom already stored, nothing written.
    // Gated at governance:shape (steward+) anyway — same rank as editing a
    // shape, because reading a compiled enforcement policy off this graph is
    // as sensitive as authoring the shape it came from.
    access: "read",
    permission: "governance:shape",
    inputSchema: { axiomIri: z.string().min(1), target: z.literal("cedar") },
    run: async ({ axiomIri }, { x }) => {
      const axiom = await getAxiom(axiomIri, x);
      if (axiom === null) return no(`No axiom at '${axiomIri}'.`, "not_found");
      const provenance = await provenanceForAxiom(axiomIri, x);
      if (provenance === null) {
        return no(
          `Refused: no policy-document statement cites axiom '${axiomIri}' — ` +
            "nothing to trace the compiled policy back to.",
          "unsupported",
        );
      }
      const shapes = parseShapes(await loadPolicyStore(x));
      const result = compileAxiom(axiom, provenance, shapes);
      return result.ok ? ok(result.compiled) : no(result.refused, "unsupported");
    },
  }),

  may_i: tool({
    description:
      "The merge gate, read-only: would this change validate, and what\n" +
      "would it derive? Runs the same before/after SHACL diff `blockingViolations`\n" +
      "uses at merge, then reasons over the after-view. WRITES NOTHING: this is\n" +
      "data, not a runtime firewall; the merge gate itself still runs at merge time.",
    // READ, and it earns the word: it validates and reasons over an in-memory
    // after-view and persists none of it. What it is NOT is cheap — two SHACL
    // passes plus a fixpoint per call. That is a step-budget argument, so it is
    // model-callable but kept out of the default set in `src/lib/ai/tools.ts`.
    access: "read",
    permission: null,
    inputSchema: { changes: z.array(StagedTripleSchema).min(1).max(200) },
    run: async ({ changes }, { x }) => {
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
      return ok({
        allowed: blocking.length === 0,
        blocking,
        warnings,
        wouldDerive: fired.slice(0, 50).map(serializeFired),
      });
    },
  }),

  run_derivation: tool({
    description:
      "Run the OWL 2 RL fixed-point reasoner over a graph (default the\n" +
      "main graph) as a background job. Returns the run id; poll it, or check the\n" +
      "runs page. Derived facts land in derived_fact and, for a main-graph run,\n" +
      "urn:weave:graph:derived, never urn:weave:graph:main directly.",
    // WRITE, despite reading as a query. `executeRun` persists: `insertFacts`
    // writes `derived_fact` rows and a main-graph run `addQuads` into
    // `urn:weave:graph:derived`, which SPARQL reads union in. Those are
    // AI-derived facts entering state a later reader trusts, with no proposal in
    // front of them, so §4 governs and a model may not fire it. Sparing main
    // itself is what keeps it legal for a HUMAN to run, not what would make it a
    // read.
    access: "write",
    permission: "graph:stage",
    inputSchema: { graph: z.string().optional() },
    run: async ({ graph }, { principal, x }) => {
      const authorName = await getUserName(principal.userId, x);
      const runId = await startDerivationRun(graph ?? MAIN_GRAPH, authorName);
      return ok({ runId, status: "running" });
    },
  }),

  explain_fact: tool({
    description:
      "Whether a fact is asserted in the main graph, and, if the\n" +
      "reasoner produced it, its full proof tree from the most recent\n" +
      "completed derivation run that recorded this exact conclusion. `proof`\n" +
      "is null for an asserted-only fact, or one no run has fired yet.",
    access: "read",
    permission: null,
    inputSchema: {
      s: z.string().min(1),
      p: z.string().min(1),
      o: z.string().min(1),
      oDatatype: z.string().optional(),
      oLang: z.string().optional(),
    },
    run: async ({ s, p, o, oDatatype, oLang }, { x }) => {
      const isLiteral = oDatatype !== undefined || oLang !== undefined;
      const oTerm: Term = isLiteral
        ? { kind: "literal", value: o, datatype: oDatatype, lang: oLang }
        : { kind: "iri", value: o };
      const { rows } = await matchQuads(
        x,
        {
          g: { kind: "iri", value: MAIN_GRAPH },
          s: { kind: "iri", value: s },
          p: { kind: "iri", value: p },
          o: oTerm,
        },
        { limit: 1, offset: 0 },
      );
      const asserted = rows.length > 0;

      const oKind = isLiteral ? "Literal" : "NamedNode";
      const latest = await findLatestDerivedFact(
        s,
        p,
        o,
        oKind,
        oDatatype ?? "",
        oLang ?? "",
        x,
      );
      if (latest === null) return ok({ asserted, proof: null });
      const run = await getRunWithFacts(latest.runId, x);
      if (run === null) return ok({ asserted, proof: null });
      const { rules } = await loadRules(x);
      const allRules = [...OWL_RL_RULES, ...rules];
      const byIri = new Map(allRules.map((r) => [r.iri, r]));
      const labels = new Map(allRules.map((r) => [r.iri, r.label]));
      const root = proofTree(latest, run.facts, byIri);
      return ok({ asserted, proof: await renderProof(root, labels) });
    },
  }),

  apply_derivation: tool({
    description:
      "Stage the surviving facts from a finished derivation run as one\n" +
      "proposal, one change per axiom. A human still reviews and merges it,\n" +
      "same as any other staged change. `exclude` carves conclusions out in\n" +
      "the same call as applying the rest, for a caller with one round-trip.",
    access: "write",
    permission: "governance:shape",
    inputSchema: {
      runId: z.string().min(1),
      exclude: z.array(z.number().int().nonnegative()).max(500).optional(),
    },
    run: async ({ runId, exclude }, { principal, x }) => {
      const authorName = await getUserName(principal.userId, x);
      const result = await applyRun(runId, authorName, exclude, x);
      if (result === null) return no(`No derivation run '${runId}'.`, "not_found");
      return ok(result);
    },
  }),

  impact_of: tool({
    description:
      "What a change to one entity could ripple into: every node\n" +
      "within `hops` (default 2) of it, tagged with the connector that\n" +
      "reaches it, who owns each affected entity (a name, not an IRI:\n" +
      "ownership is a property value, not an edge), and which SHACL checks\n" +
      "are currently failing on any of them.",
    access: "read",
    permission: null,
    inputSchema: {
      iri: z.string().min(1),
      hops: z.number().int().min(1).max(5).optional(),
    },
    run: async ({ iri, hops }, { x }) => {
      const result = await neighborhood(iri, hops ?? 2, undefined, x);
      if (result === null) return no(`No entity at '${iri}'.`, "not_found");
      const affected = result.nodes.map((n) => ({
        iri: n.iri,
        kind: n.kind,
        via: n.via,
      }));
      const affectedIris = new Set(affected.map((n) => n.iri));

      const graph = await loadGraph(x);
      const owners = [
        ...new Set(
          graph.nodes
            .filter((n) => affectedIris.has(n.iri))
            .map((n) => n.values?.owner)
            .filter((owner): owner is string => owner !== undefined),
        ),
      ];

      const { report } = await getReport(x, getStore(), MAIN_GRAPH);
      const checksAtRisk = [
        ...new Set(
          report.results
            .filter((r) => affectedIris.has(r.focusNode))
            .map((r) => r.sourceShape),
        ),
      ];

      return ok({ affected, owners, checksAtRisk });
    },
  }),

  // No merge tool, deliberately (decided 2026-07-30): agents stage, humans merge.
  // A model merging the proposal it just staged is self-approval — the exact move
  // the pre-P5 council named as killing the product's argument, and the merge
  // would have been attributed to the human as their own act.
} satisfies Record<string, AnyTool>;

export type ToolName = keyof typeof GRAPH_TOOLS;

/**
 * THE PUBLISHED SURFACE: the eight tools an external agent and our own prompts
 * actually see. `GRAPH_TOOLS` still holds twenty-one bodies; thirteen of them are
 * simply not offered.
 *
 * WHY EIGHT. Three independent reviews landed on the same finding: a model
 * choosing among twenty-one descriptions over a forty-five-node graph mis-picks
 * more often than it would over eight, and eleven of the twenty-one had no
 * declared caller anywhere in the repo. Each of the eight below earns its place
 * on evidence, not on taste:
 *
 * - `search`, `get_entity` — declared by five prompts each; the entry point and
 *   the primary read.
 * - `neighborhood`, `glossary_lookup` — three prompts each; the only walk over the
 *   connector edges, and the only structured view of house vocabulary.
 * - `get_wiki_page` — two prompts; `drift.detect` cannot do its job without it,
 *   and page bodies live in SQL where no SPARQL query reaches them.
 * - `sparql` — no declared caller, and kept anyway: it is what makes the cut safe.
 *   Every read tool held back below is a canned query a caller can now write for
 *   itself.
 * - `open_proposal`, `propose_mutations` — the whole write story. Without the pair
 *   the surface is read-only.
 *
 * The thirteen held back are NOT deleted and NOT untested: `constraints_for`,
 * `impact_of`, `may_i`, `compile_policy`, `competency_check`, `bind_code`,
 * `operation_policy`, `list_axioms`, `validate`, `explain_fact`,
 * `write_wiki_page`, `run_derivation`, `apply_derivation`. Four of them
 * (`compile_policy`, `may_i`, `impact_of`, `competency_check`) are surfaces for
 * capabilities with no consuming system at all — `policy/cedar.ts` says the full
 * mapping "waits for a real consuming PDP". Two more answer `ok` with nothing:
 * `bind_code` matches the ONE `weave:path` triple in the whole graph, and
 * `impact_of.owners` reads the ONE `owner` triple behind a plural promise
 * (both counted against the live database, 2026-08-07).
 */
export const PUBLISHED_TOOLS = [
  "search",
  "get_entity",
  "get_wiki_page",
  "neighborhood",
  "glossary_lookup",
  "sparql",
  "open_proposal",
  "propose_mutations",
] as const satisfies readonly ToolName[];

/**
 * Which tools are reachable in this process, for both adapters.
 *
 * THE FLAG. A held-back tool is off by default — not listed over MCP, not
 * offerable to a model, and a prompt that declares one fails to load. It is one
 * environment variable away for whoever wants it now:
 * `WEAVE_TOOLS_EXTRA=impact_of,may_i`, or `all` for the lot. There is no settings
 * surface and no migration, deliberately: this is a holding pen, not a feature.
 *
 * PROMOTING ONE COSTS ONE LINE. When something really consumes a held-back tool,
 * move its name into `PUBLISHED_TOOLS` above and update the pinned list in
 * `src/lib/mcp/tools.test.ts` — which is the contract statement — in the same diff.
 * ponytail: read per call rather than cached, so a test can stub the env without
 * a module reset. It is an array lookup over twenty-one names.
 */
export function enabledTools(): ToolName[] {
  const extra = (process.env.WEAVE_TOOLS_EXTRA ?? "").trim();
  if (extra === "all") return Object.keys(GRAPH_TOOLS) as ToolName[];
  const promoted = extra
    .split(",")
    .map((name) => name.trim())
    .filter((name): name is ToolName => name in GRAPH_TOOLS);
  return [...new Set<ToolName>([...PUBLISHED_TOOLS, ...promoted])];
}

/**
 * The one gate in front of every tool body, whichever adapter called it.
 *
 * NO ANONYMOUS CALLS. An MCP request always resolves a principal from its Bearer
 * token, and a model call made inside a request carries the session's user. A model
 * call made inside a pg-boss job has neither, and this refuses it: a background job
 * that wants graph tools must resolve a principal for whoever queued the work, not
 * borrow the graph as nobody. Read tools cost `null` (any authenticated caller,
 * which is what every role in the matrix holds); write tools cost `graph:stage`.
 *
 * `args` is already parsed against `inputSchema` by the caller: both adapters
 * validate before dispatch, so nothing reaches a body unvalidated.
 */
export async function runTool(
  def: AnyTool,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  if (ctx.principal === null) {
    return no(
      "Refused: this tool needs a caller identity and this call has none.",
      "no_identity",
    );
  }
  // Belt under the `AnyTool` union above. That union makes a write tool with a
  // null permission a compile error, so the check below is unreachable to the
  // type checker, and the local widening keeps it from being typed away. It
  // exists for a value built past the union: a cast, or a future adapter that
  // stops using `tool()`. Without it such a value falls through to the `null`
  // branch and runs for any authenticated caller. Refused here, once, so no
  // adapter has to remember to check it.
  const declaredPermission: Permission | null = def.permission;
  if (def.access === "write" && declaredPermission === null) {
    return no("Refused: a write tool must declare a permission.", "unsupported");
  }
  if (def.permission !== null && !can(ctx.principal.role, def.permission)) {
    return no(
      `Refused: role '${ctx.principal.role}' does not hold '${def.permission}'.`,
      "forbidden",
    );
  }
  return def.run(args as never, { ...ctx, principal: ctx.principal });
}
