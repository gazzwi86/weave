---
type: Orientation
title: MCP server
description: How an external agent (Claude Code, Claude Desktop, or any MCP client) reads and stages changes to Weave over the Model Context Protocol.
tags: [orientation, mcp, agents, api]
---

Weave ships an [MCP](https://modelcontextprotocol.io) server at `/api/mcp`, inside
the same BFF process as everything else: see [[architecture]] for why there is one
process at all. This page is about *using* it; the binding decisions behind its shape
live in `.SPEC.md` §5 and §2.

## 1. The one guarantee

**Every write an agent makes lands on a proposal branch. Nothing an agent does ever
merges itself.** A merge is always a person pressing the button in the app, never a
threshold, a confidence score, or an agent's own decision. There is deliberately no
merge tool (decided 2026-07-30): a model merging the proposal it just staged is
self-approval, even under a human-minted token.

## 2. Minting a token

Agent identity is an **agent-scoped bearer token minted by a human member**. The
token carries that human's `member.role` in full: an agent does not get a narrower
permission set of its own. What distinguishes an agent's write from the human's own
is *provenance*, not permission: every write records `prov:SoftwareAgent
actedOnBehalfOf` the minting human, so the ledger always names a person.

From the Weave UI (or directly against the BFF):

```
POST /api/v1/agent-tokens
{ "label": "My laptop — Claude Code" }

→ 201 { "id": "…", "label": "My laptop — Claude Code", "token": "wvat_…" }
```

**The `token` field is shown exactly once.** Only its SHA-256 hash is stored; there
is no way to recover it later, and no "reveal" endpoint. Copy it immediately.

```
GET    /api/v1/agent-tokens        # your own tokens: id, label, timestamps, revoked
DELETE /api/v1/agent-tokens/{id}   # revoke one of your own tokens
```

A token has no expiry (see the ponytail note in `migrations/0013_agent_tokens.sql`):
it is valid until revoked. Revoke it the moment a laptop is lost or a client is
retired.

## 3. Configuring a client

Claude Code:

```
claude mcp add --transport http weave http://localhost:3001/api/mcp \
  --header "Authorization: Bearer wvat_…"
```

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "weave": {
      "url": "http://localhost:3001/api/mcp",
      "headers": { "Authorization": "Bearer wvat_…" }
    }
  }
}
```

Any MCP client that speaks Streamable HTTP works the same way: point it at
`/api/mcp` with `Authorization: Bearer wvat_…`. There are no session cookies on this
endpoint: it is not part of the BFF's `/api/v1` contract (`public/openapi.json`
does not list it; it is MCP protocol framing, not REST).

## 4. The tools

Eight, not twenty-one. The registry (`app/src/lib/tools/registry.ts`) holds
twenty-one bodies; thirteen are held back because nothing consumes them yet, and a
model picks correctly more often from a short list than from a long one. `sparql`
answers most of what the held-back read tools answered.

**Read tools**: no permission check beyond a valid token, since every read is
already open to Readers:

| Tool | What it does |
|---|---|
| `search` | Keyword search over entity labels, relation rationales, glossary terms and wiki paragraphs. Exact words only. Start here when you don't know an IRI. |
| `get_entity` | One entity by IRI: label, kind, description, typed relations, glossary terms, wiki link. |
| `get_wiki_page` | One wiki page by path: markdown body + frontmatter. |
| `neighborhood` | Entities within N hops (max 2) of an IRI, optionally filtered by connector. |
| `glossary_lookup` | What a term means here: prefLabel, definition, alt labels, broader/narrower, and the entities it describes. |
| `sparql` | Read-only SPARQL 1.1 (SELECT/ASK/CONSTRUCT/DESCRIBE) over the guarded path: `SERVICE` is blocked, queries have a time budget and a row cap. Every pattern needs `GRAPH <urn:weave:graph:main> { … }`: instance data lives in that named graph, and a default-graph query returns nothing rather than saying so. |

**Write tools**: every one stages onto a proposal branch and checks the token's
snapshotted role before doing anything:

| Tool | Requires | What it does |
|---|---|---|
| `open_proposal` | `graph:stage` (Contributor+) | Opens a proposal branch. Returns its id. |
| `propose_mutations` | `graph:stage` | Stages explicit triples (adds/retractions) on a proposal. A human reviews every change before merge. |

An agent stops at `propose_mutations`: there is no merge tool.
Staging is cheap and reversible; merging is a person's own act, done in the app
(`src/lib/store/merge.ts`). Every write tool declares its permission in the shared
registry (`src/lib/tools/registry.ts`) and is refused if it names none. There is no
way to add a write tool here without naming one.

A large result is truncated to fit a model's context, the same budget and
`[truncated: …]` marker the app's own AI calls get: a clipped answer always says
so, never reads as a complete one.

**A refusal is JSON.** An `isError` result's text parses to
`{ error, code, retryable }`. `code` is one of `not_found`, `forbidden`,
`invalid_argument`, `unsupported`, `no_identity` or `unavailable`; only
`unavailable` sets `retryable`, because only a transient failure can answer
differently to the same call. Branch on `code`, not on the sentence.

**The held-back thirteen.** `constraints_for`, `impact_of`, `may_i`,
`compile_policy`, `competency_check`, `bind_code`, `operation_policy`,
`list_axioms`, `validate`, `explain_fact`, `write_wiki_page`, `run_derivation`
and `apply_derivation` all still work and are all still tested; they are simply
not offered. Set `WEAVE_TOOLS_EXTRA=may_i,validate` (or `all`) on the app to
reach one now. When something consumes one for real, move its name into
`PUBLISHED_TOOLS` in `app/src/lib/tools/registry.ts` and update the pinned list
in `app/src/lib/mcp/tools.test.ts`, which is the contract.

## 5. What's NOT here yet

`search` is keyword-only: `tsvector`, no embedding fusion. `search_chunk.embedding`
is NULL everywhere because no embedding provider is wired in this repo, and the tool
description says keyword rather than hybrid for exactly that reason. The rows
themselves are real. `migrations/0030_search_writer.sql` fills the table by trigger
from entities, edge rationales, glossary terms and wiki paragraphs, in the same
transaction as the write that changed them. Semantic recall needs three things and
none of them is this query: an embedding model on the BYO-key path, a job that fills
`embedding` where it IS NULL, and the RRF leg added to `SEARCH_SQL` in
`src/lib/mcp/store.ts`.
