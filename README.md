# Weave

Weave is a collaborative ontology-building workspace. Teams use it to capture
how their business actually works (the systems, processes, people and rules)
as a living knowledge graph with a wiki wrapped around it.

Think of it as a shared map of your organisation. Anyone can propose a change
to the map. A human steward reviews every proposal before it lands. AI helps
draw the map faster, but it never gets to redraw it on its own.

## Why

Your AI agents are only as reliable as the model they act on. Most companies keep that
model in six wikis, four diagrams and the heads of about six people. No two sources
agree. Retrieval over that returns plausible prose, and plausible is the failure you
cannot detect at scale.

Weave returns a typed fact instead. The fact passed a constraint check and carries
provenance back to its source. Write a rule once and Weave derives what follows across
the whole model, with a proof you can check, and compiles the same rule into the policy
your runtime enforces. Nothing an AI proposes lands until a person merges it.

Building a model like this used to be expert labour that nobody finished. Language
models made the building cheap. Governance is what keeps it true. The long version, with
the evidence and the metrics we intend to publish, is in
[docs/orientation/outcomes.md](docs/orientation/outcomes.md).

## What it does

- **Explore canvas**: a graph view of your ontology. Search, then walk
  outward hop by hop to see how things connect.
- **Wiki**: every entity gets a page. Markdown with `[[wikilinks]]`, compiled
  to RDF under the hood (W3C standards: RDF, SPARQL, SHACL, PROV).
- **Proposals**: every change stages on a branch, like a pull request for
  knowledge. Merging is always a person pressing a button.
- **Document ingest**: drop in a markdown document and AI drafts candidate
  entities and relations, as proposals, never as facts.
- **AI interviews**: an AI interviewer asks your subject-matter experts
  structured questions and stages what it learns.
- **Ask**: natural-language questions answered through guarded, read-only
  SPARQL.
- **MCP server**: external agents (Claude Code, Claude Desktop, any MCP
  client) read the graph and stage proposals over the
  [Model Context Protocol](https://modelcontextprotocol.io). See
  [docs/orientation/mcp.md](docs/orientation/mcp.md).
- **Roles and provenance**: four roles (Owner, Steward, Contributor, Reader)
  and a ledger that names a person for every change, including changes an
  agent made on someone's behalf.

The demo dataset is Bellbird, a fictional speciality-coffee company.

## Quick start

You need Docker and Docker Compose.

```bash
git clone <this-repo> && cd weave-mock
cp .env.example .env
# generate the one required secret:
#   openssl rand -base64 32   → paste into BETTER_AUTH_SECRET in .env
docker compose up --build
```

Open <http://localhost:3001> and sign up. The first account becomes the
workspace **Owner**. Mailpit (fake email, for verification mails) runs at
<http://localhost:8025>.

For the developer loop (running the app outside Docker, tests, Storybook) see
[app/README.md](app/README.md) and
[docs/contributing/setup.md](docs/contributing/setup.md).

## Connect AI (bring your own key)

Weave ships with no model connected. AI surfaces stay paused until a member
connects a provider under **Settings → Models** in the app: Anthropic or OpenAI
by API key, or a base-URL provider such as a local Ollama with no key at all.
Connecting stores the models that provider answered with, and the high/fast tier
pickers choose from them. Every AI call routes to the provider offering the
selected model. Costs stay on your own key, under your own budget.

External MCP agents bring their own model entirely. They authenticate to
Weave with an agent token a human mints, full story in
[docs/orientation/mcp.md](docs/orientation/mcp.md).

## Documentation

| Where | What |
| --- | --- |
| [docs/](docs/index.md) | The knowledge bundle: what Weave is, architecture, semantic foundation, UX rationale, risks. |
| [docs/contributing/](docs/contributing/setup.md) | Setup, workflow, and how the AI-assisted development harness works. |
| [Manual testing scenarios](docs/contributing/manual-testing-scenarios.md) | A one-hour click-through that verifies the app and teaches how it works. |
| [.SPEC.md](.SPEC.md) | The binding product and technical specification. When docs and spec disagree, the spec wins. |
| [app/README.md](app/README.md) | Stack, commands, and how to run the app itself. |

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md). The short version: run
`pnpm gate` in `app/` and paste its output in your PR. The gate defines done
here.

## License

The license decision has not landed yet. Until it does, the code stays
source-visible with all rights reserved.
