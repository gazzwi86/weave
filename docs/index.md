---
okf_version: "0.1"
type: Index
title: Weave knowledge bundle
description: Human-facing documentation for Weave, what it is, how it is built, and the standards it is built to.
tags: [index, orientation]
---

# Weave: knowledge bundle

Documentation for **humans**: what Weave is, why it works the way it does, and the
standards the code is held to. AI-facing notes live in code comments next to the code
they describe; this bundle is the narrative layer.

This directory is an [Open Knowledge Format](https://okf.md/) bundle (OKF v0.1): a tree
of Markdown files with YAML frontmatter, linked with `[[wikilinks]]`. That is the same
format the product's own wiki uses, so this bundle compiles to RDF with the same
mapping: see [[knowledge-capture]].

## Start here

| Page                         | What it covers                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| [[what-is-weave]]            | The problem, the personas, the two authoring paths, and the non-goals. Read first.                      |
| [[outcomes]]                 | The wedge, the one result that needs formal semantics, the metrics, and the field.                      |
| [[architecture]]             | The modular monolith, the three externals, Postgres as system of record, and the rejected alternatives. |
| [[semantic-foundation]]      | What each W3C standard buys, and why the UI is built on the standards' own data models.                 |
| [[knowledge-capture]]        | How prose becomes triples: the OKF wiki bridge, document ingest, and AI-led SME interviews.             |
| [[explore-and-ux-rationale]] | Why the canvas is the hero, and which proven patterns were deliberately copied.                         |
| [[how-this-was-built]]       | Why the codebase looks the way it does: the two artifacts, library choices, and conventions.           |
| [[mcp]]                      | Using the MCP server: minting an agent token, the tool set, and why there is no merge tool.             |
| [[risks]]                    | The strongest arguments against the product as designed, kept so they keep getting answered.            |

## Contributing

`contributing/` is the human-onboarding path, entered from the root
[CONTRIBUTING.md](../CONTRIBUTING.md):

| Page                          | What it covers                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| [[setup]]                     | Clone to running app, the dev loop, and production configuration (env, model keys, tokens). |
| [[workflow]]                  | Branch to merged PR: commits, the quality gate, tests by tier, reviewer expectations.       |
| [[agent-harness]]             | How AI agents co-develop this repo, and which of their guardrails apply to humans too.      |
| [[manual-testing-scenarios]]  | Ten manual scenarios that build a workspace from empty: onboarding and exploratory testing. |

`research/` holds forward-looking research notes: currently
`research/elicitation-techniques.md`, the backlog of interview techniques beyond the
five shipped Skills.

## Standards

`standards/` holds the conventions the code is written to: code style, complexity
budgets, linting, TypeScript tooling, testing, git workflow, code review,
accessibility, secrets scanning, and the semantic-web conventions. `standards/design/`
is the design system (tokens, colour, typography, components, iconography, layout,
motion, data-viz, voice). `standards/patterns/` holds golden-path code patterns.

## Sources of truth

This bundle explains; it does not decide. Authority lives elsewhere:

- **`.SPEC.md`** (repo root): the product and technical specification, including the
  binding API/BFF contract. If this bundle and `.SPEC.md` disagree, `.SPEC.md` wins.
- **`app/public/openapi.json`**: the machine-readable API contract, generated from the
  zod schemas in `app/src/lib/schemas/`. Regenerate with `pnpm openapi`.
- **`CLAUDE.md`** (repo root): the rules an agent working in this repo must follow. It
  restates no decisions; it names the commands that prove one.
- **The code**: implementation reasoning lives in comments beside the code: the ceiling,
  the trap, the rejected alternative. If this bundle states an implementation detail, the
  detail is either wrong or duplicated.

`.think.md` at the repo root is a scratchpad for live threads. It holds no decision
`.SPEC.md` does not.

## Generating the graph

`scripts/generate_graph.py` compiles this bundle's frontmatter and wikilinks into RDF
(Turtle), using the same OKF-to-triples mapping the product applies to a customer wiki:

```bash
python3 scripts/generate_graph.py --stats          # Turtle to stdout, counts to stderr
python3 scripts/generate_graph.py -o graph.ttl     # write a file
python3 scripts/generate_graph.py --selftest       # built-in checks
```

Requires PyYAML; everything else is standard library.
