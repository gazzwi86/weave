---
type: Contributing
title: Manual testing scenarios
description: A cumulative click-through that builds a workspace from empty, exercises every core surface, and doubles as onboarding for a new contributor.
tags: [contributing, testing, manual, onboarding, exploratory]
---

Ten scenarios, one continuous story, about an hour end to end. You start from an
empty database, sign up as the first Owner, and build a small ontology by hand,
by document ingest, by AI interview, and over MCP. Along the way you touch
rules, violations, roles, settings, and the audit trail.

The document serves two purposes at once:

- **Onboarding.** Run it once and you have seen how Weave works, in the order
  the concepts build on each other. Each scenario opens with the idea it
  teaches.
- **Exploratory jumping-off points.** Each scenario ends with `Explore from
here` prompts and edge cases. When a step surprises you, that is the test
  working: follow the surprise, then file what you find.

How to read the tables: **Do** is the action, **Expect** is what a healthy
build shows. Exact UI strings, commands and API payloads sit in `code spans`.
A step marked **GAP** describes intended behaviour the UI does not persist
yet: the screen works, but the state is local to the page and a reload
discards it. Every GAP is listed in the appendix and tracked in `.TASKS.md`.
When a GAP closes, the step goes green with no rewrite.

Automated coverage already defends sign-in, the entity register, the Explore
canvas, glossary search and proposal staging (`app/e2e/specs/`), the API
contract (`app/e2e/api/`), and accessibility. These scenarios deliberately
lean on what automation does not reach: ingest, interviews, Ask, governance
rules, settings, members, MCP and the ledger.

## Setup (5 min)

You need the compose stack (see [[setup]]) and two terminals.

1. Start the externals but not the app yet, then wipe the database. Resetting
   under a running app leaves its projection diverged and the health endpoint
   returns 503 until the container restarts. Reset first:

   ```bash
   docker compose up -d db mail minio
   cd app
   DATABASE_URL=postgres://weave:weave@localhost:5432/weave pnpm migrate --reset
   # expect: "reset: dropping schema public", then "applied N migration(s)"
   cd .. && docker compose up -d app
   ```

   Do **not** run `pnpm seed`. The story depends on an empty graph.

2. Confirm the stack is honest before trusting anything else:

   ```bash
   curl -s http://localhost:3001/api/v1/health | python3 -m json.tool
   ```

   Expect HTTP 200 with `"ready": true`, `"db": {"ok": true}` and
   `"projection": {... "diverged": false}`. A 503 with `"diverged": true`
   means the app booted before the reset: restart the app container.

3. Open Mailpit at <http://localhost:8025>. It should be empty.

## Scenario 1: first run and the empty workspace (5 min)

The idea: Weave refuses to fake content. An empty workspace says so, and the
first human through the door becomes the Owner.

| #   | Do                                                                  | Expect                                                                                                                                                             |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Open <http://localhost:3001>                                        | Redirects to `/sign-in` (no session)                                                                                                                               |
| 2   | Follow the sign-up link, submit an empty form                       | Field-level errors, including `Tell us your name.` and `Use at least 8 characters.`                                                                                |
| 3   | Fill `Full name`, `Work email`, `Password`, `Company`, then `Create account` | You land signed in. Verification is not a gate                                                                                                                     |
| 4   | Check Mailpit                                                       | One mail, subject `Verify your Weave email address`, containing a verification link                                                                                |
| 5   | Visit `/overview`                                                   | The first-run screen: `This workspace has no model yet`, a `Three ways in` list (`Open Import`, `Open Interviews`, `Open Explore`), and a `Why every number reads zero` card |
| 6   | Tab to the Interviews step; look at the Import step                 | `Open Interviews` carries `aria-disabled="true"` (still reachable, never plain `disabled`) with a visible note, `This needs a model key — connect one in Settings → Models.` `Open Import` and `Open Explore` are both live. Uploading works without a key |
| 7   | Open `/settings/members`                                            | Exactly one member: you, role **Owner**. First account bootstraps Owner, everyone later starts as Reader                                                            |

**Explore from here**

- Sign out and back in. Does the session survive a browser restart?
- The `Company` field on sign-up is collected but never stored. Decide whether
  that bothers you (it is a known gap).
- Open every nav item once. Each empty screen should say why it is empty, not
  render a blank table.

**Edge cases:** password of exactly 8 characters, an email with a plus tag,
double-clicking `Create account`.

## Scenario 2: build a model by hand (7 min)

The idea: the TBox (types) and the ABox (entities) are separate surfaces, and
the glossary is the one hand-authoring path that persists today.

| #   | Do                                                                                             | Expect                                                                                                                                                       |
| --- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Open `/types`, press `New custom type`                                                         | Drawer with `Type name *`, `Stratum`, `Description`, a solid picker and a `Custom properties` block                                                          |
| 2   | Create type `Roastery machine` with a required `text` property `serial`                        | Type appears in the register with a `Custom` pill                                                                                                             |
| 3   | Open `/explore`, press `New entity` in the dock                                                | Drawer with `Name *`, `Type *` (grouped by stratum), `Domain`, `Description`                                                                                 |
| 4   | Add entity `Probat P25 roaster`, press `Add to draft`                                          | Toast confirms, node lands on the canvas as a draft. **GAP:** client-only state, a reload discards it                                                        |
| 5   | Dock chevron, `New relationship`, connect two draft entities                                   | `Add to draft` stages the edge, toast names source, connector and target. Same **GAP**                                                                       |
| 6   | Pick the same entity as source and target                                                      | Error: `Pick two different entities to connect.`                                                                                                             |
| 7   | Open `/glossary`, press `+ New term`, create `Batch brew` with a one-sentence definition       | Term appears with an unconfirmed status. This write is real: it persists as SKOS quads                                                                        |
| 8   | Create `Batch brew` again                                                                      | Conflict surfaces: the API answers 409 `A term named 'Batch brew' already exists.`                                                                           |
| 9   | Reload the app                                                                                 | The glossary term and the `Roastery machine` type both survive. The canvas drafts do not (the GAP above)                                                     |

**Explore from here**

- How does the canvas behave with zero, one, and two nodes? Any layout jitter?
- Try a term with aliases in `Also known as`. Where do aliases show up?
- The register at `/entities` also offers `New entity`. Same GAP? Same drawer?

**Edge cases:** a 200-character type name, a property `Key` with spaces, a
glossary definition that is a single word.

## Scenario 3: AI surfaces with no key (5 min)

The idea: Weave is BYO-key, and the degraded state is a designed state, never
a crash. Every AI surface must pause honestly while plain reads keep working.

| #   | Do                                                             | Expect                                                                                                                                                    |
| --- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/ask`                                                    | A connect-key notice explains the AI half is paused and that reading, querying and hand-written proposals keep working                                     |
| 2   | Click the `SELECT · table` example chip, press `Run`           | The raw SPARQL path works without any key. On the empty graph the result is an empty table, not an error                                                   |
| 3   | Look at the ask bar's input and `Ask` button, tab to `Ask`      | Both carry `aria-disabled="true"` (never plain `disabled`, still in the tab order) and a visible note reads `This needs a model key — connect one in Settings → Models.` Typing and clicking do nothing |
| 4   | Open `/interviews`, look at `New interview`                    | Same gated pattern: `aria-disabled`, reachable by keyboard, the same connect-a-key note beside it. Nothing POSTs                                          |
| 5   | Open `/overview`, press `Check model health`                   | Stays live and runs: status reaches `Checked (contradiction check skipped — no model key)`. The deterministic checks ran, and the AI contradiction pass skipped and said so. This is a correct partial degradation, so the control is never gated |
| 6   | Upload nothing yet, but note the Import first-run step         | Stays live (no `aria-disabled`). Uploading records the document even before a key exists; only the Interview step is gated                                |

**Explore from here**

- Read the connect-key notice closely. Does it name what still works? It
  should.
- Kill the network mid `Run` (devtools offline). Does the error pane give you
  a way back?

**Edge cases:** pressing `Ask` with an empty question, running the `ASK ·
boolean` chip on an empty graph.

## Scenario 4: connect a model key (3 min)

The idea: one Owner action unpauses every AI surface. Settings → Models is
the home for it.

| #   | Do                                                                       | Expect                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/settings/models`, press `Add provider`                            | Drawer with `Provider`, `API key` (masked, with `Show`) and `Test connection`. **GAP:** the drawer is demo state, it does not persist a key                                             |
| 2   | Connect the key for real over the API (session cookie from the browser): | See the command below. Response: `{"provider":"Anthropic","status":"connected"}`                                                                                                       |
| 3   | Reload `/ask` and `/overview`                                            | The connect-key notices are gone, and the Ask bar and `New interview`/`Open Interviews` controls lose their `aria-disabled` and note (they were already live if a role gate did not block them)                                       |

```bash
# Sign in once with curl to capture a session cookie, then connect the key.
curl -s -c /tmp/weave-cookies.txt -X POST \
  http://localhost:3001/api/auth/sign-in/email \
  -H 'content-type: application/json' \
  -d '{"email":"you@example.com","password":"your-password"}'
curl -s -b /tmp/weave-cookies.txt -X POST \
  http://localhost:3001/api/v1/models-config/key \
  -H 'content-type: application/json' \
  -d '{"provider":"Anthropic","apiKey":"sk-ant-YOUR-KEY"}'
```

The key is encrypted at rest and never echoed back. Only an Owner may set it:
the route sits behind `settings:manage`.

**Explore from here**

- Send `{"apiKey": null}` to disconnect. Do the notices return everywhere?
- Send a nonsense provider name. Expect 404 naming the provider.
- **GAP:** the drawer's `Test connection` is a simulation (the OpenAI option
  is a standing failure demo). Note how convincing it looks.

## Scenario 5: document ingest (7 min)

The idea: a document becomes a proposal, never facts. One proposal per source
document, every claim carries its quote and a confidence band, and anything
the ontology cannot place is auto-rejected with a reason.

First write a test document:

```bash
cat > /tmp/roastery.md <<'EOF'
# Roastery operations

The Probat P25 roaster handles every production roast. Green beans arrive
from the Kilimanjaro cooperative and rest in the dry store for two weeks.
The quantum flux capacitor calibrates itself nightly.
EOF
```

| #   | Do                                             | Expect                                                                                                                                                                                                   |
| --- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/import`                                 | A real upload section headed `Upload a document (.md, .txt)` with `Choose file…`. Below it a demo dropzone advertising PDF and XLSX. The `Review queue` lists real pending changes from staged proposals |
| 2   | Upload `/tmp/roastery.md`                      | A status row walks `Queued…`, `Extracting…`, `Done`, driven by server events                                                                                                                             |
| 3   | When `Done`, follow the `Review proposal` link | A proposal exists for this one document, holding the extracted candidates as staged changes                                                                                                              |
| 4   | Inspect the candidate claims                   | Each carries the verbatim source quote and a confidence band (High, Medium, Low), with the exact value on demand                                                                                         |
| 5   | Look for the flux-capacitor claim              | Staged as already rejected, with a review note in the spirit of `References <X>, which the ontology does not define — propose the type first.`                                                           |
| 6   | Upload any `.pdf`                              | Accepted but honest: status `Not supported yet`, with an error naming the missing extractor. No fake extraction                                                                                          |
| 7   | Upload a file with no extension                | Refused with 400: `'<file>' has no recognised extension — expected .md, .txt, .pdf or .docx.`                                                                                                            |

**Explore from here**

- Upload the same document twice. Two proposals? Should there be?
- Feed it a markdown file that is one enormous sentence. What does extraction
  stage?
- Watch `/api/v1/ingest/documents/<id>/events` in the network tab. Are the
  events readable?

**Edge cases:** an empty `.md` file, a `.txt` in a non-Latin script, closing
the tab mid-extraction and returning.

## Scenario 6: review, rules and a blocked merge (9 min)

The idea: humans accept or reject every change, SHACL rules give the model
teeth, and a `Violation` blocks the write while a `Warning` only reports.

| #   | Do                                                                                                                                                                        | Expect                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/versions`, open the ingest proposal                                                                                                                                | Status `open`, actions include `Approve`, `Request changes`, `Stage a change`, `Triple diff` and `Merge into main`                                                                                                                                                                                                                                                                                                                                                            |
| 2   | Open `Triple diff`                                                                                                                                                        | Added and removed triples render. This control is never role-gated: a diff is a read                                                                                                                                                                                                                                                                                                                                                                                          |
| 3   | Accept one pending claim, reject another                                                                                                                                  | Accept sticks immediately. Reject demands a reason and refuses an empty one. Both persist across reload (these are real writes). **GAP (polish):** the reason prompt is a bare browser prompt                                                                                                                                                                                                                                                                                 |
| 4   | Open `/governance`, tab `Rules`, press `New rule`, type `Every service must record the actor that owns it.` and press `Draft with AI`                                     | A real model call (`POST /api/v1/governance/rule-draft`, prompt `governance.shape`) fills the form: shape name, `Applies to` `Service`, a `bellbird:` property path, severity and message. A line under the box names the `prov:SoftwareAgent`, the model and the prompt version. Nothing is saved yet: the draft is a filled form until you press `Commit rule`. With no model key connected the same button pauses behind the connect-key notice, the refusal of scenario 3 |
| 5   | Build a rule by hand: `Applies to` your ingested type, `Property path` `description`, `Constraint type` `required (sh:minCount 1)`, `Severity` `Violation`, and a message | The severity explainer reads `Violation blocks the write at save · Warning / Info only report to the health dashboard.` A `Generated SHACL` preview shows the shape                                                                                                                                                                                                                                                                                                           |
| 6   | Commit the rule, then reload                                                                                                                                              | The rule row expands to per-target results (`sh:ValidationResult` rows) or `✓ Conforms`. Verify it survives the reload: if it does not, that is the rules **GAP** to file                                                                                                                                                                                                                                                                                                     |
| 7   | Attempt the merge over the API (the UI button is a **GAP**, local overlay only):                                                                                          | See the command below. If a target violates the rule, expect 200 with `{"merged": false, "blocking": [...]}`. The merge is refused with named violations, not an error                                                                                                                                                                                                                                                                                                        |
| 8   | Clear the violation (accept a claim adding the missing property, or retire the rule), merge again                                                                         | `{"merged": true, ...}`. Repeating it answers 409 `already merged`                                                                                                                                                                                                                                                                                                                                                                                                            |
| 9   | Check `/overview`                                                                                                                                                         | The model health card counts violations and warnings and reflects the merge                                                                                                                                                                                                                                                                                                                                                                                                   |

```bash
# List proposals to find the id, then merge.
curl -s -b /tmp/weave-cookies.txt http://localhost:3001/api/v1/proposals | python3 -m json.tool
curl -s -b /tmp/weave-cookies.txt -X POST \
  http://localhost:3001/api/v1/proposals/<id>/merge
```

**Explore from here**

- Add the same rule at `Warning` severity. Confirm it reports on the health
  dashboard and does not block.
- Try `pattern (regex)` with an empty pattern. Then try the min and max
  count constraint with min greater than max. What validates the rule form?
- Retire a rule while its expander is open showing violations. Do the results
  clear?

**Edge cases:** a rule whose message is 500 characters, `custom SPARQL` with
a syntax error, merging a proposal with zero accepted changes.

## Scenario 7: an AI interview and the wiki (7 min)

The idea: the second capture path is a conversation. The AI interviews you,
you confirm claims sentence by sentence, and the finish stages a wiki draft
on the session's proposal.

| #   | Do                                                                                                        | Expect                                                                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/interviews`, press `New interview`                                                                 | Drawer: `Topic`, `Technique` (options `Laddering`, `Teach-back`, plus three marked `(experimental)`), `Subject`. Solo workspace: subject falls back to free text            |
| 2   | Pick `Card sort (experimental)`                                                                           | Inline warning: `Experimental: this technique's prompts are untuned — expect rougher probes.` Switch back to `Laddering`                                                    |
| 3   | Start on topic `Roastery quality checks`, answer two or three probes                                      | A disclosure banner states you are talking to an AI, and that a human reviews every claim. Probes follow the technique (laddering digs into why)                            |
| 4   | Watch the `Claims to confirm` rail                                                                        | Claims appear mid-session as cards with confidence bands and `Confirm` and `Reject` buttons                                                                                 |
| 5   | Confirm one claim, reject one, press `Finish`                                                             | `Session complete`, a wiki draft renders, and a note says confirmed claims are staged on the session's proposal under Versions                                              |
| 6   | Open `/versions`                                                                                          | The session proposal holds the confirmed claims plus the draft as a `PAGE` change. The rejected claim is not there                                                          |
| 7   | Open `/wiki`, press `New page`, create a page, add `[[<existing-page-path>\|see also]]` to the body, save | Toast: `Saved to proposal "<name>" as a PAGE change.` The wikilink renders as navigation. A link written as a CURIE (a path with a colon) renders as an entity chip instead |

**Explore from here**

- Answer a probe with `I don't know`. Does the interviewer adapt or loop?
- Contradict yourself between two answers. Does a claim capture either
  version, and what does the later drift check make of it (scenario 10)?
- Finish a session with zero confirmed claims. What does the draft contain?

**Edge cases:** a one-word topic, pasting a 2,000-word answer into one
message, pressing `Finish` immediately after starting.

## Scenario 8: Ask with a key (4 min)

The idea: natural language becomes SPARQL you can read, edit and rerun. The
system repairs a failing query exactly once, then shows its work.

| #   | Do                                                        | Expect                                                                                                                                                        |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Ask a question your merged data can answer                | Generated SPARQL appears in the editor, the result renders in a shape-aware pane (table, boolean or graph)                                                    |
| 2   | Ask about something the model does not hold               | The query runs, and the note reads `The query ran but the model holds no data matching it — likely a coverage gap in the graph rather than a wrong question.` |
| 3   | Break the generated query by hand and press `Run`         | The engine error surfaces readably against your edited query                                                                                                  |
| 4   | Paste a query using `SERVICE <http://example.org/sparql>` | Refused by the guard before execution. Federated calls never leave the box                                                                                    |
| 5   | Ask something deliberately ambiguous                      | At most one automatic repair happens (the response marks `repaired`). After that the failing query and error are shown, never a silent retry loop             |

**Explore from here**

- Save a query, reload, rerun it. Does the saved list survive?
- Ask the same question twice. How stable is the generated SPARQL?
- Try a query returning a few hundred rows. Injected limits should cap it.

**Edge cases:** a question in a language other than English, SPARQL with only
comments, an `ASK` query the model answers false.

## Scenario 9: roles, in a second browser (5 min)

The idea: permissions are a strict ladder (Owner, Steward, Contributor,
Reader). A blocked control is disabled with a visible reason, never hidden,
and the server enforces regardless.

Use a private window (or second browser) for the second account.

| #   | Do                                                                           | Expect                                                                                                                                              |
| --- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Sign up a second account in the private window                               | It lands as **Reader** (only the first account bootstraps Owner)                                                                                    |
| 2   | As the Reader, visit `/wiki`, `/glossary`, `/interviews`, `/versions`        | Controls are visible but blocked with reasons, for example `A Contributor edits the wiki — ask an Owner for the role.` Nothing is hidden            |
| 3   | As the Reader, call a write API directly (see below)                         | 403 problem+json: `Your role does not carry the '<permission>' permission required by this action.`                                                 |
| 4   | As the Owner, open `/settings/members`, change the Reader's role to **Contributor** | The role select is a real write and persists                                                                                                        |
| 5   | As the (now) Contributor, open the merged proposal on `/versions`            | Staging works. `Merge into main` is blocked: `A Steward merges proposals — ask an Owner for the role.` Publish is blocked with the Steward reason too |
| 6   | As the Contributor, open `/governance` rules and `/overview` health check    | Both blocked with `A Steward edits SHACL shapes — ask an Owner for the role.`                                                                       |
| 7   | As the Owner, invite a third address at role **Contributor**, then check Mailpit | A mail titled "… invited you to … on Weave" arrives, with an `/accept-invite?id=…` link. The invite shows in the members table as **invited**, status `pending` |
| 7b  | In the private window, sign up that third address, then open the accept link (or paste it in after sign-up) | Lands on "You're in", then **Members** shows them as **Contributor**, a real `member` row and not a local copy of it                            |
| 8   | As the Owner, try to demote yourself while you are the last Owner            | Refused: the last Owner cannot be demoted                                                                                                           |

```bash
curl -s -c /tmp/reader-cookies.txt -X POST \
  http://localhost:3001/api/auth/sign-in/email \
  -H 'content-type: application/json' \
  -d '{"email":"reader@example.com","password":"their-password"}'
curl -s -b /tmp/reader-cookies.txt -X POST \
  http://localhost:3001/api/v1/glossary/terms \
  -H 'content-type: application/json' \
  -d '{"name":"Should fail","definition":"A Reader cannot write this."}'
```

**Explore from here**

- Tab through a blocked control with the keyboard. The reason should be
  reachable by screen reader (`aria-disabled`, not `disabled`).
- `/settings/models` renders its controls for every role. Server-side the
  writes are Owner-only. Decide how you feel about that gap (it is filed).
- Remove the second member, then check `/activity`: their past actions must
  survive removal.

**Edge cases:** two tabs signed in as different roles sharing one browser
profile, a role change taking effect in an already-open tab.

## Scenario 10: agents, MCP and the audit trail (7 min)

The idea: external agents act with a token a human mints, carry that human's
rank, and every action lands in the ledger naming both the agent and the
person. There is deliberately no merge tool.

```bash
# Mint a token with your Owner cookie (plaintext is shown exactly once):
curl -s -b /tmp/weave-cookies.txt -X POST \
  http://localhost:3001/api/v1/agent-tokens \
  -H 'content-type: application/json' \
  -d '{"label":"Manual test run"}'

# Call an MCP tool with it (put the minted token in $WEAVE_TOKEN):
curl -s -X POST http://localhost:3001/api/mcp \
  -H "Authorization: Bearer $WEAVE_TOKEN" \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"sparql","arguments":{"query":"SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }"}}}'
```

| #   | Do                                                                 | Expect                                                                                                                                                     |
| --- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Mint a token as above                                              | 201 with a `wvat_` token. `GET /api/v1/agent-tokens` lists it without ever echoing the secret                                                              |
| 2   | Call the `sparql` tool                                             | A triple count from your merged graph                                                                                                                      |
| 3   | Call `search` with any query                                       | Zero hits. **GAP:** nothing populates search embeddings yet, so MCP search is keyword-only over empty chunks                                               |
| 4   | Call `open_proposal`, then `propose_mutations` on the returned id  | Real staged writes: the proposal appears on `/versions` like any human draft                                                                               |
| 5   | Call a write tool with a schema-invalid argument                   | A clean tool error naming the offending field, nothing written                                                                                             |
| 6   | Call with a mangled token                                          | 401 problem+json: `Unknown, malformed or revoked token.`                                                                                                   |
| 7   | Revoke the token (`DELETE /api/v1/agent-tokens/<id>`), call again  | 204 on the revoke, then the same 401                                                                                                                       |
| 8   | Open `/activity/history`                                           | Ledger rows for the MCP calls: agent typed `prov:SoftwareAgent · MCP`, `On behalf of` naming you. The swimlane view seats agents below humans              |
| 9   | Run `Check model health` on `/overview` again, now with a key      | Status reaches `Checked`. Any findings render as cards with a quote and a `Dismiss` button (Steward-gated)                                                 |
| 10  | Open `/notifications`, click `Mark all read`, then reload the page | Rows navigate to their subjects. The unread dot on the bell clears, and every row stays read after the reload: read-state persists per member, server-side |

**Explore from here**

- Point a real MCP client (Claude Code, Claude Desktop) at
  `http://localhost:3001/api/mcp` with the token, per [[mcp]]. Does tool
  discovery list nine tools and no merge?
- Mint a token as the Contributor. Its writes should carry Contributor rank,
  not yours.
- Dismiss a drift finding, reload, rerun the check. Does it stay dismissed?

**Edge cases:** two tokens active at once, a token minted then used after the
minter's role changes, `neighborhood` with `hops` of 3 (schema caps it at 2).

## Appendix: known gaps this document flags

Every **GAP** above is intended behaviour the current build fakes locally or
lacks. They are tracked in `.TASKS.md` under the demo-local UI entry. The
list, for orientation:

| Surface                | Gap                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `/types`               | Type create and extend are UI-local, no write route                                   |
| `/explore`, `/entities`| Entity and relationship drafts are client state, lost on reload                       |
| `/versions`            | Proposal create, `Merge into main` and publish buttons are local overlays, API is real |
| `/versions`            | Reject reason uses a bare browser prompt                                              |
| `/settings/models`     | Provider drawer and `Test connection` are demo state, key connect is API-only         |
| `/settings/models`     | Owner-only gating is server-side only, the screen renders for every role              |
| `/import`              | The `Review queue` section is a canned fixture, the upload path is real               |
| `/governance`          | `Draft with AI` in the rule drawer is a canned heuristic                              |
| `/insights`            | The feed is a canned fixture, no reasoner slice yet                                   |
| `/explore` Ask panel   | The answer is canned                                                                  |
| `/notifications`       | `Mark all read` and read-state are UI-local                                           |
| MCP `search`           | Keyword-only over unpopulated chunks, returns no hits                                 |
| Agent tokens           | No settings screen, minting is API-only                                               |

When you close one, delete its row here and its **GAP** marker above in the
same change. The scenario step then stands as the regression test.
