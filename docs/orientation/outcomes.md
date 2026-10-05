---
type: Orientation
title: Outcomes and the case for adoption
description: What gets cheaper, safer, faster or more accurate, the one result that needs formal semantics, and what is not yet proven.
tags: [orientation, product, strategy]
---

## The wedge, in one sentence

Your AI agents are only as reliable as the model they act on.

Companies now point agents at their own operations and find the agents cannot be
trusted. The operating model lives in six wikis, four diagrams and the heads of about
six people. No two sources agree. Retrieval over that returns plausible prose, and
plausible is the failure you cannot detect at scale.

Weave is the system of record for how a company works, built so an agent can act on it.
An agent asks a question and gets a typed fact. The fact passed a constraint check and
carries provenance back to its source. See [[what-is-weave]] for the product shape and
[[architecture]] for how it is built.

## The problem, stated without one ontology word

Three costs land today, before anyone says the word ontology.

1. Nobody can answer a question that crosses systems. Which systems have no owner. Does
   this process break the retention policy. What breaks if we change payments. Today a
   meeting answers these, which means opinion answers these.
2. Change is planned blind. Impact analysis is a person asking around until they stop
   finding new things. The failure is silent: you ship, and the thing nobody remembered
   breaks.
3. AI agents inherit the mess and multiply it. This part is new and it is the sharp end.

## The one result that needs formal semantics

A fair reviewer asks the falsifiable question. Name one important result that needs
formal ontology semantics and cannot be reached more simply with a domain model, typed
APIs, a workflow engine and policy-as-code.

The answer: given facts authored on their own by people who never read each other's
work, Weave returns the facts that follow, across the whole model, each with a
derivation a machine can check. Weave then compiles the governing axiom into the policy
the runtime enforces, so the thing that enforces and the thing that explains come from
one source.

A worked case. A steward writes the rules once. Anything that integrates with a payment
terminal is a card-data component. Card-data components sit in PCI scope. Hosted-on is
transitive. Months later, someone on another team adds two ordinary facts. The loyalty
app integrates with the Square terminal. The loyalty app is hosted on a shared runtime.
Nobody asks a question. Weave reports a fact nobody wrote: the loyalty app sits in PCI
scope, and so does the runtime under it. With it comes a proof tree that names every
rule that fired and every premise it used, down to the asserted leaves.

Each alternative, taken on its own terms:

| Alternative | What it gives | What it cannot do |
| --- | --- | --- |
| Domain model | Consistency inside one service | Anything across service boundaries |
| Typed APIs | The questions an endpoint exists for | The crossing question nobody planned for |
| Workflow engine | Runs rules against data someone planned for | Consequences over data added later, by people who never read the rule |
| Policy-as-code | A decision for one input | Ranging over the model, reporting what it derived, or being generated from the model |
| Property graph, GraphRAG | Traversal, similarity, paths | Entailment, an audit-ready justification, compiling to a decision point |

Weave treats Cedar and Rego as compile targets, not competitors. `lib/policy/cedar.ts`
compiles one axiom shape and refuses by name every shape it cannot map. A policy that
compiles weaker than the constraint it came from is worse than no policy, because the
compliance owner now holds evidence that lies.

The code behind the claim sits in `app/src/lib/reason`. The rule table is OWL 2 RL, held
as fixed queries that no user edits. The engine runs to a fixed point. It is tested
against the W3C RL cases and differentially against EYE, an independent reasoner. Proof
trees are rebuilt on demand rather than stored, and a node is flagged when its rule was
edited after the fact fired. The families that are not implemented are listed with
reasons, so the coverage claim stays bounded.

Be exact about what that subset does not cover, because a reader will check. Disjoint
classes are declared and inventoried, not violation-checked. The functional-property
rules emit inert flags that say two individuals must be the same thing, and nothing
merges on them. Checking a constraint is SHACL's job here and deriving a fact is the
reasoner's job. Neither pretends to be the other.

A second result is less impressive and may matter more. Competency questions are stored
with the model and run on demand: your model answers 41 of 47 questions. That is a
completeness score for the model itself. No domain model, API layer or workflow engine
can tell you whether your picture of the business is finished.

## What this buys an AI-heavy engineering organisation

The limit on agents that build and run a platform is not model quality. It is the
specification the agents build from.

- Ground truth for build agents. Types, constraints and the glossary are the contract.
  An agent that writes a service is checked against the model, not against a reviewer's
  memory.
- Reliability for operating agents. A checked fact with provenance, in place of a
  retrieval snippet. This is why the MCP server is the product surface. See [[mcp]].
- Human understanding and change planning. Architects read the same model the agents
  query. Impact analysis becomes a query with a derivation, so a plan can be argued
  with rather than trusted.
- Better calls on where to automate. You cannot choose what to automate until the work,
  its owners, its data classes and its rules sit in one place you can query.

Governance is what keeps all four alive once AI writes most of the content. Published
LLM document extraction runs at 85 to 92 percent accuracy on a clean, bounded task. At
that rate an unreviewed, agent-authored model is a confident source of false claims.
The rule here is that nothing an AI proposes lands until a person merges it. The day a
confidence threshold auto-merges claims, the wedge is gone: the model becomes a wiki
with an audit trail that says an AI approved itself.

## Why this failed before, and why now

Ontology-based process modelling is not a new idea, and its earlier failure is on the
record. Corea, Fellmann and Delfmann (arXiv:2107.06146, 2021) asked why industry
adoption is nowhere to be seen while academia agrees on the benefits. They split the job
into seven requirements and found the field had worked almost only on R6, reasoning.

| | Requirement | State before LLMs | Weave |
| --- | --- | --- | --- |
| R1 | Create the ontology | Expert hand-authoring. The blocker. | Interviews, ingest, axiom proposal |
| R2 | Standardise terms | Manual | Glossary and language alignment |
| R3 | Annotate | Called unfeasible in practice | Model extraction, staged as proposals |
| R4 | Verify annotations | Thin | SHACL, and an axiom must compile to be proposed |
| R5 | Evolve the model | Thin. The paper's headline gap. | Proposal branches, versions, drift detector |
| R6 | Reason over it | The one well-served area | OWL 2 RL with proofs |
| R7 | Fit the people and the use case | Barely studied | Open. See "What is not proven". |

Their conclusion asks for less work on new ways to use these models and more work on
creating and maintaining them. That is a research agenda handed to a product team, and
it names the half that got cheap after 2023. The reason to build this now is that
language models collapsed the cost of R1 to R3. The claim is about cost, not about
ontologies becoming newly good.

Two supporting findings from the same reading:

- Preisig (Processes 2021, 9:592) reports that published process models are
  systematically incomplete, with assumptions the author hid or never noticed. Eleven
  printed equations expanded to close to a hundred once analysed. His conclusion, that
  errors in the model are the most costly errors, is why he builds the model from an
  ontology instead of writing documentation beside it.
- Chen and colleagues (Electronics 2025, 14:2145) measured model-driven key information
  extraction at 95.5 percent precision and 91.5 percent document accuracy on a public
  set, falling to 85.29 percent on one company's real invoices. Their manual baseline
  was about 70 documents a day at five minutes each, or 5.83 hours of a person. Both
  halves matter: extraction is worth automating and is not safe unreviewed. The task is
  invoices, not ontology mining, so treat the number as an order of magnitude, not a
  transfer.

## What we intend to measure

Weave has no customers and the demo data is a fictional coffee company. No percentage
below is a result. Each is a metric with a plan.

| Metric | Baseline to beat | Why it decides something |
| --- | --- | --- |
| Agent task success on crossing questions | Wiki plus retrieval, same question set | The headline number. It decides whether the semantic stack earns its keep. |
| Rejection rate for AI-proposed facts at review | 85 to 92 percent extraction accuracy, from the literature above | Says whether the human gate is load-bearing or theatre |
| Impact analysis lead time | Days of asking around | The change-planning claim, in hours |
| Contradictions and unowned systems found per audit cycle | Nothing in the category reports this | The output no alternative produces |

## The field

| Who | Their pitch | Where Weave differs |
| --- | --- | --- |
| Palantir Foundry and AIP | Business objects, links and governed actions, so every app, analysis and agent works from one semantic layer | The nearest comparator, and the one to answer plainly. Foundry's ontology is a typed object layer, not formal semantics: no entailment, no proof tree, no compiling to a decision point. Foundry has live pipeline integration and lineage from source systems, which Weave does not. Reported friction is price opacity and the labour of building and owning the ontology, which is R1 to R3 unsolved at enterprise price. Weave is open source, runs in your own cloud, and exports everything. |
| LeanIX, Ardoq, Bizzdesign | Application portfolio and dependency management | Staleness is the acknowledged core problem, and the vendor answer is surveys, reminders and flagging records nobody edited for six months. Nagging is a weak answer to a labour problem. Weave answers R5 with elicitation, ingest and a drift detector that reads the model against its own prose. None of the three reasons, so none derives a fact or shows a proof. |
| dbt semantic layer, Cube | One definition of each metric across BI tools | Metrics, not an operating model. No actors, processes, policies or capabilities, and constraints on numbers rather than on the business. |
| GraphRAG, from Microsoft and Neo4j | Better retrieval by putting graph structure over documents | Structure without semantics: no entailment, no constraint checking, no justification. The best retrieval answer available, and the sharpest case against our own stack. It is the baseline the agent accuracy metric has to beat. |

## What is not proven

- No customers, no adoption data, no return-on-investment number. Every percentage on
  this page is cited to a paper about another domain.
- The value question is open. Does a typed, reasoned graph beat a wiki plus retrieval
  for agent accuracy. [[risks]] records it as open and it is the next number to produce.
- R7, contextual fit, is the requirement the field never studied and the one we can
  assert least. [[risks]] carries the matching critique: every time expert vocabulary
  reaches the user, the fix has been to add an AI button that translates it.
- The buyer segment is not committed. [[risks]] argues we borrow enterprise ceremony
  without enterprise substance, and lack the near-zero-ceremony path a small business
  needs, and that choosing one is the highest-value move available.
