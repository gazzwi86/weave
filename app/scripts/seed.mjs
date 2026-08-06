/**
 * Load app/src/data/*.json into Postgres.
 *
 *   DATABASE_URL=postgres://... pnpm seed
 *
 * The JSON under src/data is SEED INPUT, never runtime state (.TASKS.md item 1).
 * This turns it into rows: the ontology and the glossary become quads, wiki pages
 * become wiki_page rows, and everything operational lands in the tables 0003 added.
 *
 * IDEMPOTENT for demo content, structurally rather than by convention: almost every
 * statement is an upsert against a natural key, so running it twice leaves exactly
 * the row counts one run leaves. Quads go through `addQuads` from src/lib/db — the
 * same function the app writes with — which appends `change_log` in the same
 * statement as the quad and inserts nothing on a re-add, so a second run also logs
 * nothing and the oxigraph projection watermark stays honest.
 *
 * The one deliberate exception: `ai_provider`, `provider_model`, `model_tier` and
 * `ai_budget` (seedModels below) are runtime configuration, not demo content — a
 * human sets them through the UI once the deployment is up, and re-asserting the
 * fixture over that on every rebuild is a bug, not idempotence. Those four are
 * written once, on the first run against an empty database, and never touched again.
 *
 * The whole load is ONE transaction: a seed that fails halfway leaves an empty
 * database rather than a half-modelled ontology nobody can tell is incomplete.
 */
import { createHash } from "node:crypto";

import { hashPassword } from "better-auth/crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ensureMembership } from "../src/lib/auth/bootstrap.ts";
import { addQuads } from "../src/lib/db/quads.ts";
import { withTransaction } from "../src/lib/db/pool.ts";
import { internTerm } from "../src/lib/db/terms.ts";
import { assertMonotonic } from "../src/lib/reason/monotonic.ts";
import { renderShapeToQuads, shapeIri } from "../src/lib/shacl/render.ts";
// Triple derivation lives in graph-triples.mjs so the eval fixture generator
// (prompts/evals/fixtures/gen.mjs) derives the SAME graph this seeder loads.
import {
  BELLBIRD,
  expand,
  graphTriples,
  iri,
  kindIri,
  termTriples,
} from "./graph-triples.mjs";

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "../seed/data");
const read = (name) => JSON.parse(readFileSync(path.join(DATA, `${name}.json`), "utf8"));

/** The published graph — same constant the exporter cuts a version from. */
const MAIN = "urn:weave:graph:main";

/** The mock's clock. Authored labels say "Jul 18" and mean this year. */
const MOCK_YEAR = 2026;

/**
 * "Jul 18" -> 2026-07-18T00:00:00Z. Used only where a table demands a real
 * TIMESTAMPTZ (`proposal.merged_at`, guarded by the baseline's proposal_merged_at check)
 * while the API renders the authored label beside it. Deterministic on purpose: a
 * clock reading here would make the second seed run differ from the first.
 */
function mockDate(label) {
  const parsed = Date.parse(`${label} ${MOCK_YEAR} UTC`);
  if (Number.isNaN(parsed)) throw new Error(`unparseable date label: ${label}`);
  return new Date(parsed).toISOString();
}

/**
 * Multi-row upsert keyed on `keys`, returning the stored rows.
 *
 * Re-running the seed after editing the JSON updates rows rather than skipping
 * them, which is why this is DO UPDATE and not DO NOTHING — DO NOTHING would also
 * return no rows, and the callers that need a generated id would break.
 *
 * `table`, the column names and `keys` all come from this file's own literals;
 * every value goes through a placeholder.
 */
async function upsert(x, table, rows, keys) {
  if (rows.length === 0) return [];
  const cols = Object.keys(rows[0]);
  const placeholders = (r) => cols.map((_, c) => "$" + String(r * cols.length + c + 1));
  const values = rows.map((_, r) => "(" + placeholders(r).join(", ") + ")").join(", ");
  const updates = cols.filter((c) => !keys.includes(c));
  const setList = updates.map((c) => `${c} = EXCLUDED.${c}`).join(", ");
  const onConflict = updates.length === 0 ? "DO NOTHING" : `DO UPDATE SET ${setList}`;
  const { rows: stored } = await x.query(
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES ${values}
     ON CONFLICT (${keys.join(", ")}) ${onConflict} RETURNING *`,
    rows.flatMap((row) => cols.map((c) => row[c])),
  );
  return stored;
}

// ---------------------------------------------------------------------------
// Graph -> quads
// ---------------------------------------------------------------------------

/**
 * Presentation: `presentation` rows, not quads (migrations/0007).
 *
 * Node coordinates, kind colour/shape and connector line style — everything the
 * canvas needs and the ontology does not. Keys are the API's own field names, so
 * the pivot in src/lib/store/triples.ts reads them straight through.
 */
function presentationRows(graph) {
  const rows = [];
  const put = (subject, values) => {
    for (const [key, value] of Object.entries(values)) {
      rows.push({ iri: subject, key, value: String(value) });
    }
  };
  for (const node of graph.nodes) put(expand(node.iri), { x: node.x, y: node.y });
  for (const [id, kind] of Object.entries(graph.kinds)) {
    put(kindIri(id), { color: kind.color, shape: kind.shape, solid: kind.solid });
  }
  for (const [id, connector] of Object.entries(graph.connectors)) {
    put(BELLBIRD + id, {
      dash: connector.dash,
      markerStart: connector.markerStart,
      markerEnd: connector.markerEnd,
      weight: connector.weight,
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Provenance — append-only, hash-chained (the baseline)
// ---------------------------------------------------------------------------

/** Ascending string compare, 0 when equal — so ties fall through to the next key. */
function cmp(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** JSON with object keys sorted at every depth, so the hash input is stable. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  const entries = Object.keys(value)
    .sort()
    .map((k) => JSON.stringify(k) + ":" + canonical(value[k]));
  return `{${entries.join(",")}}`;
}

/**
 * the baseline fixes what the chain covers — (seq, prev_hash, actor_id, activity, target,
 * payload, created_at) — but not the bytes. Defined here, once: sha256 over the
 * canonical JSON of those seven in that order, prev_hash as lowercase hex (null for
 * genesis), created_at as its ISO-8601 string. A verifier must reproduce exactly this.
 */
function chainHash(row) {
  const input = canonical([
    row.seq,
    row.prevHash === null ? null : row.prevHash.toString("hex"),
    row.actorId,
    row.activity,
    row.target,
    row.payload,
    row.createdAt,
  ]);
  return createHash("sha256").update(input).digest();
}

/**
 * The ledger is append-only and its trigger blocks UPDATE and DELETE, so this is the
 * one loader that cannot upsert. Idempotency comes from `external_id`: rows already
 * present are skipped, and anything new chains onto the current tip.
 */
async function seedProvenance(x, log) {
  const { rows: seen } = await x.query("SELECT external_id FROM provenance");
  const have = new Set(seen.map((r) => r.external_id));
  const pending = log
    .filter((a) => !have.has(a.id))
    // The activity feed is authored newest-first; the ledger is oldest-first, so the
    // chain runs the same direction time does.
    .map((a) => ({
      ...a,
      // `date` is the day and `dayFraction` the position within it — the same two
      // numbers the timeline axis renders, so the ledger and the axis cannot disagree.
      createdAt: new Date(
        Date.parse(`${a.date}T00:00:00Z`) + Math.round(a.dayFraction * 86_400_000),
      ).toISOString(),
    }))
    // Ties broken by id so the chain — and therefore every hash in it — is the same
    // whatever order the JSON happens to be in.
    .sort((a, b) => cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id));
  if (pending.length === 0) return 0;

  const { rows: tip } = await x.query(
    "SELECT hash FROM provenance ORDER BY seq DESC LIMIT 1",
  );
  let prevHash = tip.length === 0 ? null : tip[0].hash;

  for (const activity of pending) {
    const { rows } = await x.query("SELECT nextval('provenance_seq_seq') AS seq");
    const row = {
      seq: Number(rows[0].seq),
      prevHash,
      actorId: activity.agent,
      activity: activity.type,
      // The fixture's prov:used / prov:generated are display labels ("v14",
      // "draft (6 changes)"), not IRIs, and `target` is documented as an IRI or a
      // wiki path. Nothing here is either, so it stays NULL rather than carrying a
      // string that would not resolve.
      target: null,
      payload: {
        label: activity.activity,
        when: activity.when,
        date: activity.date,
        day: activity.day,
        dayFraction: activity.dayFraction,
        used: activity.used,
        generated: activity.generated,
        ...(activity.onBehalfOf === undefined ? {} : { onBehalfOf: activity.onBehalfOf }),
        ...(activity.revisionOf === undefined ? {} : { revisionOf: activity.revisionOf }),
        ...(activity.plan === undefined ? {} : { plan: activity.plan }),
      },
      createdAt: activity.createdAt,
    };
    prevHash = chainHash(row);
    await x.query(
      `INSERT INTO provenance (seq, prev_hash, hash, actor_id, activity, target, payload, created_at, external_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        row.seq,
        row.prevHash,
        prevHash,
        row.actorId,
        row.activity,
        row.target,
        row.payload,
        row.createdAt,
        activity.id,
      ],
    );
  }
  return pending.length;
}

// ---------------------------------------------------------------------------
// Loaders — one per dataset
// ---------------------------------------------------------------------------

async function seedMembers(x, members, agents) {
  await upsert(
    x,
    "principal",
    // `you` is not stored as such: it says "this row is the person asking", which is
    // a property of the REQUEST. What IS stored is who the deployment demos as (the
    // fallback for an unauthenticated read), and members.json's `you: true` is the one
    // place the fixture states that.
    //
    // NO `role` — the baseline never had the column. members.json's `role` is the PERMISSION,
    // and it lands in Better Auth's `member` table via seedAccounts below.
    members.map((m) => ({
      is_persona: m.you === true,
      id: m.id,
      type: m.type,
      name: m.name,
      title: m.title,
      email: m.email,
      initials: m.initials,
      status: m.status,
      last_active: m.lastActive,
    })),
    ["id"],
  );
  await upsert(
    x,
    "prov_agent",
    Object.entries(agents).map(([name, a]) => ({
      name,
      initials: a.initials,
      type: a.type,
      mcp: a.mcp ?? false,
    })),
    ["name"],
  );
}

async function seedIntegrations(x, data) {
  await upsert(
    x,
    "integration",
    data.integrations.map((i) => ({
      name: i.name,
      category: i.category,
      monogram: i.monogram,
      color: i.color,
      status: i.status,
      last_sync: i.lastSync ?? null,
      host: i.host ?? null,
      description: i.description,
    })),
    ["name"],
  );
  await upsert(
    x,
    "ingest_source",
    data.ingestSources.map((name) => ({ name })),
    ["name"],
  );
}

/**
 * `ai_provider`, `provider_model`, `model_tier` and `ai_budget` are RUNTIME
 * CONFIGURATION, not demo content, despite living beside it in models.json: which
 * provider is connected, its key and base URL, which models each tier points at, and
 * the budget policy are all things a human sets through the UI (settings.ts,
 * models-config/budget/route.ts) after the seed has run once. `provider_model` for a
 * connected provider is worse than stale seed data — it is overwritten from a LIVE
 * catalogue probe on every connect, so re-inserting the fixture's fictional models
 * clobbers a real probe result, not just a demo fixture.
 *
 * Upserting these on every run (as the rest of this file does for actual demo
 * content) means every `docker compose up --build` reasserts the fixture over
 * whatever the user has since configured. So this writes them ONCE: if `ai_provider`
 * already has a row, this deployment's config has already left the seed's hands
 * (either from a prior seed or from someone connecting a provider) and nothing here
 * is touched again. A first run against an empty database still seeds all four.
 */
export async function seedModels(x, models) {
  const { rows: seeded } = await x.query("SELECT 1 FROM ai_provider LIMIT 1");
  if (seeded.length > 0) return;

  await upsert(
    x,
    "ai_provider",
    models.providers.map((p) => ({
      name: p.name,
      status: p.status,
      latency_ms: p.latencyMs ?? null,
      host: p.host ?? null,
      base_url: p.baseUrl ?? null,
    })),
    ["name"],
  );
  await upsert(
    x,
    "provider_model",
    models.providers.flatMap((p) =>
      (p.models ?? []).map((model) => ({ provider: p.name, model })),
    ),
    ["provider", "model"],
  );
  const tiers = Object.entries(models.tiers);
  await upsert(
    x,
    "model_tier",
    tiers.map(([tier, t]) => ({ tier, hint: t.hint, selected: t.selected })),
    ["tier"],
  );
  await upsert(
    x,
    "ai_budget",
    [
      {
        id: true,
        enabled: models.budget.enabled,
        monthly_cap_usd: models.budget.monthlyCapUsd,
        alert_at_pct: models.budget.alertAtPct,
        hard_stop: models.budget.hardStop,
      },
    ],
    ["id"],
  );
  // Nothing seeds spend, usage or prices, and that is the point (0022): spend
  // is a SUM over `ai_call`, which only real model calls write, and Weave ships
  // no vendor price list to invent. A fresh deployment honestly reads $0.00.
}

async function seedProposals(x, data, versions) {
  for (const p of data.proposals) {
    const graphId = await internTerm(x, iri(`urn:weave:branch:${p.id}`));
    await upsert(
      x,
      "proposal",
      [
        {
          id: p.id,
          graph_id: graphId,
          title: p.name,
          status: p.status,
          author_id: p.owner,
          created_at: mockDate(p.opened),
          merged_at: p.mergedOn === undefined ? null : mockDate(p.mergedOn),
          intent: p.intent,
          opened_label: p.opened,
          merged_label: p.mergedOn ?? null,
          reported_approvals: p.approvals,
        },
      ],
      ["id"],
    );
    await upsert(
      x,
      "proposal_change",
      p.changes.map((c, seq) => ({
        proposal_id: p.id,
        seq,
        actor_id: p.owner,
        // §7 keeps ONE discriminated change table, so the display shape rides in the
        // payload rather than growing columns. Gate 3 left MOD open — "a DEL+ADD pair
        // or a payload convention" — and this takes the payload branch: one authored
        // change is one row, and splitting it into two would misreport the change
        // count and lose the note that explains the pair.
        kind: { ADD: "QUAD_ADD", MOD: "QUAD_ADD", DEL: "QUAD_DEL", PAGE: "PAGE_UPSERT" }[
          c.tag
        ],
        payload: { entity: c.entity, kind: c.kind, tag: c.tag, note: c.note },
        // `reviewed` is gone (migrations/0020): the seed's ticked-off changes are
        // `accepted`, the rest `pending`, which is the tri-state that always meant it.
        // `review_note` is not optional on a rejection — `proposal_change_rejection_has_note`
        // (migrations/0011) is what makes "rejected, nobody said why" unrepresentable.
        status: c.status,
        review_note: c.reviewNote ?? null,
      })),
      ["proposal_id", "seq"],
    );
    for (const [seq, conflict] of p.conflicts.entries()) {
      const [stored] = await upsert(
        x,
        "proposal_conflict",
        [{ proposal_id: p.id, seq, question: conflict.question }],
        ["proposal_id", "seq"],
      );
      await upsert(
        x,
        "proposal_conflict_option",
        conflict.options.map((o, ix) => ({
          conflict_id: stored.id,
          ix,
          label: o.label,
          source: o.source,
          is_picked: conflict.pick === ix,
        })),
        ["conflict_id", "ix"],
      );
    }
  }

  // No triple diffs are seeded. They are derived from `change_log` between two versions'
  // watermarks (src/lib/store/history.ts); `version_diff`/`version_diff_line` and the
  // authored lines they held were dropped in migrations/0031.

  const mainId = await internTerm(x, iri(MAIN));
  /*
   * `is_current` is RUNTIME state, not seed input: publishing moves it, and
   * `model_version_one_current` allows exactly one. Re-seeding a database where
   * someone has published would otherwise reassert the seed's own current row and
   * violate that index — which is precisely what broke a re-seed after the e2e
   * suite published a version. So seed every row as not-current, then claim the
   * flag only if nothing holds it.
   */
  await upsert(
    x,
    "model_version",
    versions.map((v) => ({
      id: v.id,
      graph_id: mainId,
      published_at_label: v.publishedAt,
      published_by: v.by,
      is_current: false,
    })),
    ["id"],
  );
  const seedCurrent = versions.find((v) => v.current);
  if (seedCurrent !== undefined) {
    await x.query(
      `UPDATE model_version SET is_current = true
        WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM model_version WHERE is_current)`,
      [seedCurrent.id],
    );
  }
  /*
   * Watermarks for the seeded versions, same reasoning as migrations/0031's backfill:
   * the seed loads a graph that has no recorded past, so there is no log position at
   * which v13 differs from v14 and inventing three would be the authored diff again.
   * Every seeded row is cut at the head of the log AFTER the quads above have landed,
   * which is the only honest answer — recorded history starts here. Rows a real publish
   * minted keep their own watermark: this only ever raises a zero.
   */
  await x.query(
    `UPDATE model_version SET change_log_version = (SELECT COALESCE(max(version), 0) FROM change_log)
      WHERE change_log_version = 0`,
  );
}

/** "completed Jul 21" -> "Jul 21": the date out of an authored status label. */
function endLabel(when) {
  const match = /([A-Z][a-z]{2} \d{1,2})/.exec(when);
  if (match === null) throw new Error(`no date in interview label: ${when}`);
  return match[1];
}

async function seedInterviews(x, data) {
  const requests = data.requests;
  await upsert(
    x,
    "interview_request",
    requests.map((r) => ({
      id: r.id,
      topic: r.topic,
      goal: r.goal,
      status: r.status,
      when_label: r.when,
      reported_claims: r.claims,
    })),
    ["id"],
  );
  await upsert(
    x,
    "interview_request_sme",
    requests.flatMap((r) => r.smes.map((sme) => ({ request_id: r.id, sme }))),
    ["request_id", "sme"],
  );
  await upsert(
    x,
    "interview_request_technique",
    requests.flatMap((r) =>
      r.technique.map((technique) => ({ request_id: r.id, technique })),
    ),
    ["request_id", "technique"],
  );

  const byId = new Map(requests.map((r) => [r.id, r]));
  // A session exists only where an interview actually started: the live one and the
  // completed one. 'draft' and 'sent' requests have nothing to record yet.
  const session = async (requestId, status) => {
    const request = byId.get(requestId);
    await upsert(
      x,
      "interview_session",
      [
        {
          id: requestId,
          request_id: requestId,
          // Names, not principal ids: SMEs include people who are not workspace
          // members at all (Rod Sampera), so the name is the only key that covers
          // everyone the fixture interviews.
          subject_id: request.smes[0],
          technique: request.technique[0],
          status,
          created_by: "Gareth Williams",
          // The request's own label says when it ended ("completed Jul 21"), so the
          // date is read off it rather than hardcoded — the next session to complete
          // must not inherit this one's date.
          ended_at: status === "complete" ? mockDate(endLabel(request.when)) : null,
        },
      ],
      ["id"],
    );
  };

  await session(data.session.interviewId, "in_progress");
  await upsert(
    x,
    "interview_utterance",
    data.session.transcript.map((m, seq) => ({
      session_id: data.session.interviewId,
      seq,
      speaker: m.who,
      speaker_name: m.who === "ai" ? null : byId.get(data.session.interviewId).smes[0],
      ref: null,
      text: m.text,
    })),
    ["session_id", "seq"],
  );

  const resultsId = data.results.interviewId;
  await session(resultsId, "complete");
  const stored = await upsert(
    x,
    "interview_utterance",
    data.results.transcript.map((u, seq) => ({
      session_id: resultsId,
      seq,
      speaker: u.who === "ai" ? "ai" : "sme",
      speaker_name: u.who === "ai" ? null : u.who,
      ref: u.id,
      text: u.text,
    })),
    ["session_id", "seq"],
  );
  const idByRef = new Map(stored.map((r) => [r.ref, r.id]));

  await upsert(
    x,
    "interview_claim",
    data.results.claims.map((c, seq) => ({
      session_id: resultsId,
      seq,
      utterance_id: idByRef.get(c.utterance),
      text: c.text,
      // The API talks in whole percent (0-100); the baseline stores the 0-1 fraction a
      // confidence actually is. One multiplication at each edge, no lost precision.
      confidence: c.confidence / 100,
      technique: c.technique,
      status: "pending",
      mutation_tag: c.mutation?.tag ?? null,
      mutation_label: c.mutation?.label ?? null,
      wiki_draft: c.wikiDraft ?? null,
    })),
    ["session_id", "seq"],
  );

  const [conflict] = await upsert(
    x,
    "interview_conflict",
    [{ session_id: resultsId, seq: 0, question: data.results.conflict.question }],
    ["session_id", "seq"],
  );
  await upsert(
    x,
    "interview_conflict_option",
    data.results.conflict.options.map((o, ix) => ({
      conflict_id: conflict.id,
      ix,
      who: o.who,
      claim: o.claim,
      utterance_id: idByRef.get(o.utterance),
    })),
    ["conflict_id", "ix"],
  );
}

async function seedWiki(x, wiki, graphId) {
  await upsert(
    x,
    "wiki_section",
    Object.entries(wiki.sections).map(([key, label]) => ({ key, label })),
    ["key"],
  );
  const pages = await upsert(
    x,
    "wiki_page",
    wiki.pages.map((p) => ({
      graph_id: graphId,
      path: p.id,
      // ponytail: the schema's `body: string[]` is paragraphs, stored joined by a
      // blank line and split back on read — which is also exactly what the OKF
      // exporter wants to write to a .md file. Ceiling: a paragraph containing a
      // blank line would come back as two. Upgrade path if the wiki ever grows real
      // block structure: parse markdown on read instead of splitting.
      body: p.body.join("\n\n"),
      // `resource` rather than `entities`: that is the frontmatter key the wiki
      // schema documents and docs/scripts/generate_graph.py compiles from.
      frontmatter: {
        title: p.title,
        type: p.type,
        tags: p.tags,
        resource: p.entities,
        by: p.by,
        when: p.when,
        ...(p.governanceDoc === undefined ? {} : { governanceDoc: p.governanceDoc }),
      },
    })),
    ["graph_id", "path"],
  );

  const idByPath = new Map(pages.map((p) => [p.path, p.id]));
  for (const page of wiki.pages) {
    const revisions = await upsert(
      x,
      "wiki_revision",
      (page.revisions ?? []).map((r, seq) => ({
        page_id: idByPath.get(page.id),
        seq,
        who: r.who,
        when_label: r.when,
        what: r.what,
      })),
      ["page_id", "seq"],
    );
    const bySeq = new Map(revisions.map((r) => [r.seq, r.id]));
    await upsert(
      x,
      "wiki_revision_diff",
      (page.revisions ?? []).flatMap((r, seq) =>
        (r.diff ?? []).map((d, ix) => ({
          revision_id: bySeq.get(seq),
          ix,
          op: d.op,
          text: d.text,
        })),
      ),
      ["revision_id", "ix"],
    );
  }
}

/**
 * Governance documents, statements and SHACL shape DEFINITIONS.
 *
 * `governance.json` still carries `targets` and `fails` per rule because
 * `RuleSchema` requires them and `test/store-fixture.ts` parses the file through it
 * — but they are DERIVED to equal what the live validator computes off `graph.json`,
 * not authored. Regenerate them when the shapes or the model change; an authored
 * number here is the contradiction docs/risks.md item 17 objects to. Nothing below
 * reads them: a shape's targets and fails are validation results, computed on demand
 * and cached ~1h per named graph.
 */
// oxigraph term (post-skolemise: NamedNode or Literal, never a blank node) ->
// the `db/terms.ts` `Term` shape `addQuads` expects. Duplicated from
// `backfill-shapes.mjs` on purpose: this file has no shared-script module to
// hang a one-off helper off, same reasoning as `constraints.ts`'s duplicated
// `ShaclError` (task 2's header).
const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";
function toDbTerm(t) {
  if (t.termType === "NamedNode") return { kind: "iri", value: t.value };
  if (t.termType === "Literal") {
    const datatype = t.datatype.value;
    return {
      kind: "literal",
      value: t.value,
      ...(datatype && datatype !== XSD_STRING ? { datatype } : {}),
      ...(t.language ? { lang: t.language } : {}),
    };
  }
  throw new Error(`renderShapeToQuads left a ${t.termType} in the output — a skolem bug`);
}

export async function seedGovernance(x, gov) {
  await upsert(
    x,
    "gov_document",
    gov.documents.map((d) => ({ name: d.name, category: d.category })),
    ["name"],
  );
  // Definitions only. `fails` and `targets` are validation RESULTS: Gate 3 decided
  // those are computed on demand and cached ~1h per named graph (.TASKS.md item 5),
  // and seeding them would freeze a report that must be recomputed to mean anything.
  //
  // Shapes render straight into their policy graph as SHACL RDF: `shacl_shape` is gone (migration 0025), and `renderShapeToQuads` is the
  // SAME function `scripts/backfill-shapes.mjs` uses, so seed and backfill can never
  // disagree about what a shape means. A shape ties to the document of whichever
  // statement cites it; the seed has no unattached shape, so `urn:weave:policy:workspace`
  // never fires here — it exists for the rule drawer (task 8), not this loop.
  const documentByShapeId = new Map(
    gov.statements.filter((s) => s.shape).map((s) => [s.shape, s.document]),
  );
  const shapeIriById = new Map();
  for (const rule of gov.rules) {
    // encodeURIComponent: a gov_document.name is human prose ("Data Governance
    // Policy v2") and a raw space is not a legal IRI code point — see the
    // matching comment in backfill-shapes.mjs, which hit this first.
    const graph = documentByShapeId.has(rule.id)
      ? `urn:weave:policy:${encodeURIComponent(documentByShapeId.get(rule.id))}`
      : "urn:weave:policy:workspace";
    const quads = renderShapeToQuads({
      id: rule.id,
      targetKind: rule.targetKind,
      targetLabel: rule.targetLabel,
      path: rule.path,
      severity: rule.severity,
      constraint: rule.constraint,
      message: rule.message,
      source: rule.source ?? null,
      note: rule.note ?? null,
    });
    await addQuads(
      x,
      graph,
      quads.map((q) => ({
        s: toDbTerm(q.subject),
        p: toDbTerm(q.predicate),
        o: toDbTerm(q.object),
      })),
    );
    const iri = shapeIri(rule.id);
    shapeIriById.set(rule.id, iri);
    await upsert(
      x,
      "axiom",
      [
        {
          iri,
          kind: "check",
          label: rule.id,
          graph,
          severity: rule.severity,
          source: rule.source ?? null,
          created_by: "seed",
        },
      ],
      ["iri"],
    );
  }
  // Derivation axioms. A check says what data must look like; a derivation works
  // out new facts from the ones already there, and it is the half of the Rules
  // screen that has nothing to show without seeded data — the OWL 2 RL builtins
  // fire, but nobody authored them, so the review-by-rule card the design is
  // built around never appears.
  //
  // The body lives in the policy graph as `sh:rule` / `sh:construct`, which is
  // exactly what `ruleBodies()` reads back (lib/reason/store.ts). The
  // intermediate node is a minted path IRI rather than a blank node, following
  // skolem.ts's convention, so the pair round-trips through the quad store.
  for (const rule of gov.derivations ?? []) {
    // Same gate the API route, the AI-draft path and the MCP tool apply at
    // save time (monotonic.ts) — the seeder writes straight into the policy
    // graph via addQuads, bypassing all three, so nothing else checks a
    // seeded rule body before the fixpoint loop treats it as monotone. Throws
    // loudly rather than skip-and-continue: bad seed data is a bug in this
    // repo, not something to silently drop.
    try {
      assertMonotonic(rule.construct);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `seed derivation rule '${rule.id}' failed the monotonicity gate: ${detail}`,
      );
    }
    const graph = `urn:weave:policy:${encodeURIComponent(rule.document)}`;
    const iri = shapeIri(rule.id);
    const ruleNode = `${iri}/rule`;
    const SH = "http://www.w3.org/ns/shacl#";
    await addQuads(x, graph, [
      {
        s: { kind: "iri", value: iri },
        p: { kind: "iri", value: `${SH}rule` },
        o: { kind: "iri", value: ruleNode },
      },
      {
        s: { kind: "iri", value: ruleNode },
        p: { kind: "iri", value: `${SH}construct` },
        o: { kind: "literal", value: rule.construct },
      },
      {
        s: { kind: "iri", value: iri },
        p: { kind: "iri", value: "http://www.w3.org/2000/01/rdf-schema#label" },
        o: { kind: "literal", value: rule.label },
      },
    ]);
    await upsert(
      x,
      "axiom",
      [
        {
          iri,
          kind: "derivation",
          label: rule.label,
          graph,
          severity: null,
          source: rule.source ?? null,
          created_by: "seed",
        },
      ],
      ["iri"],
    );
  }
  await upsert(
    x,
    "gov_statement",
    gov.statements.map((s) => ({
      name: s.name,
      document: s.document,
      section: s.section,
      quote: s.quote,
      rfc: s.rfc,
      axiom_iri: s.shape ? (shapeIriById.get(s.shape) ?? null) : null,
      modelled_as: s.modelledAs ?? null,
    })),
    ["name"],
  );
  await upsert(
    x,
    "gov_statement_dictates",
    gov.statements.flatMap((s) =>
      (s.dictates ?? []).map((node_id) => ({ statement_name: s.name, node_id })),
    ),
    ["statement_name", "node_id"],
  );
}

/**
 * Competency questions (Phase 3b):
 * a saved SPARQL ASK/SELECT plus its expected shape, run on demand from the Questions
 * tab. `created_by: "seed"` matches every other demo-authored row.
 */
async function seedCompetency(x, questions) {
  await upsert(
    x,
    "competency_question",
    questions.map((q) => ({
      id: q.id,
      question: q.question,
      sparql: q.sparql,
      expect_kind: q.expectKind,
      expect_value: q.expectValue,
      source: q.source ?? null,
      created_by: "seed",
    })),
    ["id"],
  );
}

/**
 * A sign-in-able account per human member — so `docker compose up` produces a demo
 * anybody can open, not a login screen with no valid credential behind it.
 *
 * Better Auth owns `user` and `account` (migrations/0002), and this writes those two
 * tables directly. That is safe because the only thing it needs from Better Auth is
 * the password hash, and `better-auth/crypto` exports `hashPassword` as a plain
 * module — no server config, no BETTER_AUTH_SECRET, no HTTP endpoint, and no `@/…`
 * alias for scripts/ts-resolve.mjs to choke on. (e2e/personas.ts says the only
 * honest ways to make an account are the HTTP or server API. That was true when it
 * was written and is not any more; the comment is stale and that file is owned
 * elsewhere.)
 *
 * IDEMPOTENT despite a per-call random salt: an existing account is skipped before
 * anything is hashed, so the stored hash never churns and a second run writes zero
 * rows. Ids are derived from the email rather than generated, so a re-run of a
 * partially-seeded database converges instead of duplicating.
 *
 * e2e/preflight.ts signs in FIRST and only signs up on failure, so seeded accounts
 * make the suite faster rather than breaking it — as long as the password matches,
 * which is why the literal below is e2e/personas.ts's `PERSONA_PASSWORD` default and
 * why both read the same E2E_PASSWORD override.
 */
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- local demo fixture, see above
const DEMO_PASSWORD = process.env.E2E_PASSWORD ?? "bellbird-e2e-persona";

/** Stable per-email id, so re-seeding cannot mint a second row for one person. */
const authId = (prefix, email) =>
  `seed-${prefix}-${createHash("sha256").update(email).digest("hex").slice(0, 24)}`;

/*
 * The demo workspace's RBAC roles (.SPEC.md §2, src/lib/auth/access.ts) come straight
 * off members.json's `role` — the ONE role vocabulary (decided 2026-07-29). There used
 * to be a `PERSONA_ROLES` map here, keyed by email, beside a JSON file keyed by email:
 * the same duplication at the fixture layer that `principal.role` was at the schema
 * layer, and it went the same way.
 *
 * Gareth is the architect and the deployment's founder, so he holds the bootstrap
 * grant — Owner AND Steward. Shelley holds a BARE Steward on purpose: the Steward is
 * §3's "named ontology owner", the person who works the review queue, and Owner keeps
 * merge only so the deployment is not locked out if that person leaves. With the two
 * separated, the demo can show a Steward merging and still being refused the members
 * screen, which is the whole point of the middle two rows of the matrix.
 */
async function seedAccounts(x, members) {
  const people = members.filter((m) => m.type === "person" && m.email);
  const { rows: existing } = await x.query(
    `SELECT lower(email) AS email FROM "user" WHERE lower(email) = ANY ($1::text[])`,
    [people.map((m) => m.email.toLowerCase())],
  );
  const have = new Set(existing.map((r) => r.email));
  const pending = people.filter((m) => !have.has(m.email.toLowerCase()));

  // The mock's clock again: a `now()` here would make the second seed differ from
  // the first on any database where the first run only got halfway.
  const when = mockDate("Jul 18");
  for (const member of pending) {
    const userId = authId("user", member.email);
    await x.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, false, $4, $4) ON CONFLICT DO NOTHING`,
      [userId, member.name, member.email, when],
    );
    await x.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
       VALUES ($1, $2, 'credential', $2, $3, $4, $4) ON CONFLICT (id) DO NOTHING`,
      [authId("account", member.email), userId, await hashPassword(DEMO_PASSWORD), when],
    );
  }

  // Membership runs for EVERY persona, not just the ones just created: the accounts
  // may predate this file (the seed is idempotent and older databases exist), and a
  // persona with no member row would be refused every mutation. `ensureMembership` is
  // the same function the first-sign-up hook calls, so both paths agree on the shape
  // of the rows and on there being exactly one organization.
  for (const member of people) {
    await ensureMembership(x, authId("user", member.email), member.role);
  }
  return pending.length;
}

/**
 * Names the Bellbird deployment's one organization row (auth/bootstrap.ts's
 * `ensureOrganization` creates it with the generic name "Workspace" — this is
 * what turns it into the persona's own workspace). Must run AFTER seedAccounts:
 * that is what guarantees the row already exists. `description`/`region` land in
 * `metadata`, the same free-form column src/lib/store/settings.ts reads them
 * back from.
 */
async function seedWorkspace(x, workspace) {
  await x.query(
    `UPDATE organization SET name = $1, metadata = $2
     WHERE id = (SELECT id FROM organization ORDER BY "createdAt" LIMIT 1)`,
    [
      workspace.name,
      JSON.stringify({ description: workspace.description, region: workspace.region }),
    ],
  );
}

async function seedNotifications(x, notifications) {
  await upsert(
    x,
    "notification",
    // `unread` is not stored: it is COUNT(*) FILTER (WHERE NOT read) at read time.
    notifications.map((n) => ({
      id: n.id,
      category: n.category,
      read: n.read,
      title: n.title,
      body: n.body,
      context: n.context,
      when_label: n.when,
      link_section: n.link.section,
      link_sub: n.link.sub,
      link_tab: n.link.tab ?? null,
    })),
    ["id"],
  );
}

// ---------------------------------------------------------------------------

const run = async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const graph = read("graph");
  const nodeIriById = new Map(graph.nodes.map((n) => [n.id, expand(n.iri)]));

  const counts = await withTransaction(async (tx) => {
    const quads = await addQuads(tx, MAIN, [
      ...graphTriples(graph),
      ...termTriples(read("terms"), nodeIriById),
    ]);
    await upsert(tx, "presentation", presentationRows(graph), ["iri", "key"]);
    const mainId = await internTerm(tx, iri(MAIN));

    const members = read("members");
    await seedMembers(tx, members, read("activity").agents);
    const accounts = await seedAccounts(tx, members);
    await seedWorkspace(tx, read("workspace"));
    await seedNotifications(tx, read("notifications"));
    await seedIntegrations(tx, read("integrations"));
    await seedModels(tx, read("models"));
    await seedGovernance(tx, read("governance"));
    await seedCompetency(tx, read("competency"));
    await seedProposals(tx, read("proposals"), graph.versions);
    await seedInterviews(tx, read("interviews"));
    await seedWiki(tx, read("wiki"), mainId);
    const provenance = await seedProvenance(tx, read("activity").log);
    return { quads, provenance, accounts };
  });

  console.log(
    `seeded: ${counts.quads} new quad(s), ${counts.provenance} new ledger row(s), ` +
      `${counts.accounts} new sign-in account(s)`,
  );
  console.log("(zero on a re-run is the point — everything else upserts in place)");
};

// Guarded so `seedModels` (exported above) can be imported and unit-tested against a
// fake `x.query` without also running the whole seed against DATABASE_URL — that part
// of the CLI behaviour only fires when this file is the process entrypoint, exactly as
// `node scripts/seed.mjs` invokes it.
if (import.meta.url === `file://${process.argv[1]}`) {
  run().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
