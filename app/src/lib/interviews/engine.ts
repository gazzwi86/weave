/**
 * The interview session engine: turn-taking, checkpoint claim distillation, claim
 * confirmation (staging onto the session's one proposal) and the finish-time
 * narrative. Nothing here ever writes to the published graph — every confirmed
 * claim becomes a `proposal_change` a steward reviews (.SPEC.md §4, restated in
 * src/lib/store/proposals.ts and src/lib/ingest/extract.ts, which this file's
 * confirm path deliberately mirrors for the same reason: one resolution rule for
 * "does the ontology define this kind/connector", not two).
 *
 * THE TURN QUERIES THE GRAPH ITSELF. `interview.probe` declares its own tools
 * (`tools:` frontmatter) and `nextAiTurn` binds them to the human running the
 * session. The old shape handed every turn one `ontologySummary()` snapshot chosen
 * by this file, which meant an interviewer could not check a named entity the
 * expert had just mentioned, and could not see that an answer contradicted an edge
 * the graph already held, because neither was in the snapshot. Those are the two
 * highest-value moves in an interview, and both needed a lookup nobody could make.
 * Now they are one tool call.
 *
 * `draft_axioms` is still computed here, and stays that way on purpose: a rule
 * drafted at the last checkpoint lives on the session's PROPOSAL, not in the
 * graph, so no read tool can reach it. Precomputing what a tool cannot see is
 * retrieval; precomputing what a tool can see is a stale snapshot.
 *
 * AGENT SDK FINDING (ponytail — see .notes-interviews.md for the long version):
 * `@anthropic-ai/claude-agent-sdk` was evaluated and rejected, so it is not a
 * dependency here. It shells out to a `claude-code` CLI binary
 * (`pathToClaudeCodeExecutable` in sdk.mjs) rather than calling the API in-process.
 * A Next.js route handler is not a place to spawn and manage a child process per
 * request. The upgrade path this note used to name — "the day a turn needs its OWN
 * tool calls" — arrived and was taken WITHOUT the SDK: the tool loop lives in the
 * AI SDK's own `streamText`, driven from `ai/complete.ts`, so a turn is still one
 * `streamComplete()` call and the dependency was never needed.
 */
import {
  complete,
  type OnChunk,
  type OnTool,
  streamComplete,
  unfenceJson,
} from "@/lib/ai/complete";
import { modelTools } from "@/lib/ai/tools";
import { AxiomCandidateSchema, scoreAxiomCandidate } from "@/lib/axioms/propose";
import type { Executor } from "@/lib/db/pool";
import { resolvePrincipalForUser } from "@/lib/jobs/principal";
import type { AgentPrincipal } from "@/lib/mcp/tokens";
import { renderPrompt } from "@/lib/prompts";
import { completeProse, STYLE_BLOCK } from "@/lib/prose/validate";
import type {
  ClaimAction,
  InterviewClaim,
  SessionDetail,
  Technique,
} from "@/lib/schemas/interviews";
import { EXPERIMENTAL_TECHNIQUES } from "@/lib/schemas/interviews";
import {
  appendUtterance,
  claimsForSession,
  getClaim,
  getSessionMeta,
  insertClaim,
  listUtterances,
  rejectClaimRow,
  setSessionProposal,
  completeSession as markSessionComplete,
  confirmClaimRow,
  type ClaimRow,
  type SessionMeta,
  type UtteranceRow,
} from "@/lib/store/interviews";
import { addProposalChange } from "@/lib/store/proposals";
import { ontologySlice, ontologySummary } from "@/lib/store/ontology";
import { renderClaimSentence } from "@/lib/store/readability";
import { lookupByLabel, lookupDefined, resolveEntity } from "@/lib/store/resolve";
import { W } from "@/lib/store/triples";

import { z } from "zod";

/** Confidence bands a claim card shows instead of a bare number (.SPEC.md §4). */
export function confidenceBand(confidence: number): "High" | "Medium" | "Low" {
  if (confidence >= 0.8) return "High";
  if (confidence >= 0.5) return "Medium";
  return "Low";
}

/**
 * Claim distillation batches at checkpoints, not per-utterance  * review budget) — every CHECKPOINT_EVERY utterances (either speaker), not just
 * SME ones, so a long AI-heavy stretch still checkpoints.
 * ponytail: fixed N rather than a stage-aware cadence. Upgrade path: let each
 * technique's skeleton name its own checkpoint stage instead of a flat count.
 */
export const CHECKPOINT_EVERY = 6;
export const shouldCheckpoint = (utteranceCount: number): boolean =>
  utteranceCount > 0 && utteranceCount % CHECKPOINT_EVERY === 0;

const transcriptText = (utterances: readonly UtteranceRow[]): string =>
  utterances.length === 0
    ? "(nothing said yet)"
    : utterances.map((u) => `[${u.ref}] ${u.speaker}: ${u.text}`).join("\n");

/**
 * "- <label>" lines joined for a prompt input, or the empty-input sentinel
 * `renderPrompt` throws on a missing declared input, so a session with no
 * drafts yet needs the same convention `open_threads` already uses
 * (`"(not tracked yet)"`, engine.ts's own module doc) — here, `"(none)"`.
 * Pure, so both branches are covered without a database.
 */
export function renderDraftAxioms(lines: readonly string[]): string {
  return lines.length > 0 ? lines.join("\n") : "(none)";
}

/**
 * Seeds for `ontologySlice`: the session topic plus every label a confirmed
 * claim mentions — the entities this session's axiom drafts are actually
 * about (Part I §9's "relevant-slice retrieval"), not the whole ontology.
 * Pure over already-fetched rows, so it is covered without a database.
 */
export function axiomSeeds(topic: string, claims: readonly ClaimRow[]): string[] {
  const labels = claims
    .filter((c) => c.status === "confirmed")
    .flatMap((c) => [c.payload.subject, c.payload.object]);
  return [topic, ...new Set(labels)];
}

/**
 * The technique skeleton is rendered ONCE per session and reused as every probe
 * turn's `technique_stage` — .SPEC.md's "technique body = session skeleton; the
 * agent probes freely inside it" reads as one skeleton governing the whole
 * conversation, not a cursor this engine advances stage-by-stage.
 * ponytail: no stage cursor. Ceiling: the model must infer its own progress
 * through the skeleton from the transcript each turn. Upgrade path: store
 * `current_stage` on interview_session and pass only that stage's text.
 */
async function techniqueSkeleton(session: SessionMeta): Promise<string> {
  const rendered = await renderPrompt(`interview.technique.${session.technique}`, {
    topic: session.topic,
  });
  return rendered.text;
}

/**
 * One AI turn: probe prompt in, model reply out, stored as the next utterance.
 * With `onChunk` the reply is streamed as it is written — the SME is sitting in
 * front of it, and on a local model the turn takes 10–120s. Without it the
 * buffered call runs, because the opening turn has nobody watching yet.
 *
 * `onTool` only fires on the streamed path for the same reason: nobody is watching
 * the opening turn, so there is nowhere to report a lookup to.
 */
async function nextAiTurn(
  x: Executor,
  session: SessionMeta,
  principal: AgentPrincipal | null,
  onChunk?: OnChunk,
  onTool?: OnTool,
): Promise<UtteranceRow> {
  // `drafts` stays precomputed and `graphContext` does not, and the difference is
  // the point. A pending axiom draft is THIS session's own unfinished business —
  // the model cannot look it up, because it is not in the graph yet, it is on the
  // session's proposal. The ontology snapshot was the opposite: a thing the model
  // can now read for itself, whenever the conversation actually needs it.
  const [utterances, drafts] = await Promise.all([
    listUtterances(x, session.id),
    pendingAxiomDrafts(x, session),
  ]);
  const skeleton = await techniqueSkeleton(session);
  const probe = await renderPrompt("interview.probe", {
    technique_stage: skeleton,
    transcript: transcriptText(utterances),
    // ponytail: no open-thread tracking yet — every probe re-reads the full
    // transcript instead, which is the fallback the prompt itself allows
    // ("threads opened but not yet followed" is empty rather than untracked).
    open_threads: "(not tracked yet)",
    // Bidirectional interviews (Part I §9, §19.9): a
    // rule drafted at the last checkpoint feeds the next question, so the
    // interview can confirm or refute it instead of only extracting.
    draft_axioms: renderDraftAxioms(drafts),
  });
  const tools = modelTools({ principal, x }, probe.meta.tools);
  const { text: reply } =
    onChunk === undefined
      ? await complete(probe.meta.tier, probe.text, x, {
          tools,
          surface: "interview.probe",
          principal,
        })
      : await streamComplete(probe.meta.tier, probe.text, onChunk, x, {
          tools,
          onTool,
          surface: "interview.probe",
          principal,
        });
  return appendUtterance(x, session.id, "ai", assertAnswered(reply));
}

/**
 * A probe reply is free prose, so there is no schema to hold it to. There is still
 * one shape it must not have.
 *
 * `complete.ts` records the measurement: a weak model handed tool definitions can
 * print a tool call as JSON in its TEXT instead of calling it. That is not an
 * answer, and an interview persists what it gets as the interviewer's next
 * question, so the blob would be shown to the expert as if a person had asked it
 * and would then be read back as transcript on every later turn. Refuse it in the
 * shape the surrounding code already uses for "this model cannot do the job":
 * a named error naming the model's behaviour, not a truncated answer.
 */
export function assertAnswered(reply: string): string {
  const text = reply.trim();
  if (text === "") throw new EmptyProbeError("returned nothing");
  const looksLikeToolCall =
    /^[[{]/.test(text) &&
    /"(?:name|function|tool_calls|arguments|parameters)"\s*:/.test(text);
  if (looksLikeToolCall) {
    throw new EmptyProbeError(
      "printed a tool call as text instead of calling the tool, so it never asked a question",
    );
  }
  return text;
}

/** The model produced no usable probe. Named so the route can report it honestly. */
export class EmptyProbeError extends Error {
  constructor(what: string) {
    super(
      `The interviewer model ${what}. Pick a model that handles tool calling in ` +
        `Settings → Models: a small local model often cannot.`,
    );
    this.name = "EmptyProbeError";
  }
}

/**
 * Starts a session: creates its first (AI) turn so there is something to answer.
 * Also the AI's reply to whatever was just said — it re-reads the transcript
 * fresh each time, so there is no separate "resume" path — which is why
 * `replyTurn` below is the same function under the name the utterances route
 * reads. `onChunk` is what the two uses actually differ in: the reply has an
 * SSE stream to feed, the opening turn is answering a plain JSON POST.
 */
export async function openingTurn(
  x: Executor,
  sessionId: string,
  principal: AgentPrincipal | null,
  onChunk?: OnChunk,
  onTool?: OnTool,
): Promise<UtteranceRow> {
  const session = await getSessionMeta(x, sessionId);
  if (session === null) throw new Error(`No interview session '${sessionId}'`);
  return nextAiTurn(x, session, principal, onChunk, onTool);
}

export const replyTurn = openingTurn;

const CandidateClaimSchema = z.object({
  subject: z.string().min(1),
  predicate: z.string().min(1),
  object: z.string().min(1),
  kind: z.string().min(1),
  quote: z.string().min(1),
  utterance_ids: z.array(z.string()).min(1),
  confidence: z.number().min(0).max(1),
  unknown_type: z.string().optional(),
});
/**
 * The items the model got right, with the malformed ones dropped and counted.
 *
 * Generic because BOTH model passes in a checkpoint need it and only one had it:
 * the axiom pass kept a whole-batch `parse` and a bare `JSON.parse`, and a shim
 * run on 2026-08-07 proved the consequence. A reply that missed the envelope threw
 * a ZodError out of the utterances route, so the turn produced no reply and no
 * claims while the SME's own utterance had already been persisted. The transcript
 * then showed two consecutive expert lines with the interviewer's turn simply
 * gone.
 */
export function usableItems<T>(
  raw: unknown,
  key: string,
  item: z.ZodType<T>,
): { items: T[]; dropped: number } {
  const envelope = z.object({ [key]: z.array(z.unknown()) }).safeParse(raw);
  if (!envelope.success) return { items: [], dropped: 0 };
  const items: T[] = [];
  let dropped = 0;
  for (const candidate of envelope.data[key]) {
    const one = item.safeParse(candidate);
    if (one.success) items.push(one.data);
    else dropped += 1;
  }
  return { items, dropped };
}

/** Model output is text before it is JSON, so a malformed body is not a crash. */
export function parseModelJson(raw: string): unknown {
  try {
    return JSON.parse(unfenceJson(raw));
  } catch {
    return null;
  }
}

/** The claims the model got right, with the malformed ones dropped and counted. */
export function usableClaims(raw: unknown): {
  claims: z.infer<typeof CandidateClaimSchema>[];
  dropped: number;
} {
  const { items, dropped } = usableItems(raw, "claims", CandidateClaimSchema);
  return { claims: items, dropped };
}

export interface DistilledClaim {
  id: string;
  sentence: string;
  confidence: number;
}

/**
 * Runs `interview.claim` over utterances not yet covered by an existing claim,
 * and stores one `interview_claim` row per candidate — pending, unconfirmed,
 * exactly what the checkpoint claim card shows. Resolution against the ontology
 * (does this kind/connector exist) is deliberately NOT done here — only at
 * confirmation (see `confirmClaim`), because the ontology can gain the missing
 * kind between the checkpoint and the SME confirming it.
 */
export async function distillClaims(
  x: Executor,
  sessionId: string,
  utterances: readonly UtteranceRow[],
): Promise<DistilledClaim[]> {
  if (utterances.length === 0) return [];
  const session = await getSessionMeta(x, sessionId);
  if (session === null) return [];
  const byRef = new Map(utterances.map((u) => [u.ref, u]));
  const summary = await ontologySummary(x);
  const rendered = await renderPrompt("interview.claim", {
    utterances: utterances.map((u) => `${u.ref}: ${u.speaker}: ${u.text}`).join("\n"),
    ontology_summary: summary,
  });
  const principal = await resolvePrincipalForUser(session.createdBy, x);
  const { text: raw } = await complete(rendered.meta.tier, rendered.text, x, {
    surface: "interview.claim",
    principal,
  });
  const parsed = usableClaims(parseModelJson(raw));

  const out: DistilledClaim[] = [];
  for (const c of parsed.claims) {
    const utterance = c.utterance_ids
      .map((id) => byRef.get(id))
      .find((u) => u !== undefined);
    if (utterance === undefined) continue; // the model cited an id that isn't real — drop it
    // Rendered against whatever labels/templates already exist; a claim naming an
    // undefined kind/connector simply falls back to "{subject} —{predicate}→
    // {object}" (readability.ts's own fallback) until it is resolved at
    // confirmation — see the module doc.
    const sentence = await renderClaimSentence(
      { s: c.subject, p: c.predicate, o: c.object },
      x,
    );
    const id = await insertClaim(
      x,
      sessionId,
      utterance.id,
      sentence,
      c.confidence,
      session.technique,
      {
        subject: c.subject,
        predicate: c.predicate,
        object: c.object,
        kind: c.kind,
      },
    );
    out.push({ id, sentence, confidence: c.confidence });
  }
  return out;
}

/** Runs a checkpoint distillation if the utterance count just crossed a boundary.
 *  The axiom pass runs FIRST, over the same undistilled window `distillClaims`
 *  is about to consume — `distillClaims` marks those utterances claimed, so
 *  drafting axioms after it would see an empty window (§19.9). */
export async function checkpointIfDue(
  x: Executor,
  sessionId: string,
): Promise<DistilledClaim[]> {
  const utterances = await listUtterances(x, sessionId);
  if (!shouldCheckpoint(utterances.length)) return [];
  await draftAxiomsIfDue(x, sessionId);
  const undistilled = await import("@/lib/store/interviews").then((m) =>
    m.undistilledUtterances(x, sessionId),
  );
  return distillClaims(x, sessionId, undistilled);
}

/** "- <label>" lines, one per pending axiom drafted-but-unconfirmed on the
 *  session's proposal — the `interview.probe` input a drafted rule feeds back
 *  into (Part I §9's bidirectional paragraph). `proposal_id = $1` with a null
 *  `session.proposalId` matches no row by SQL's own NULL semantics, so "no
 *  proposal yet" needs no separate branch here. */
async function pendingAxiomDrafts(x: Executor, session: SessionMeta): Promise<string[]> {
  const { rows } = await x.query<{ label: string }>(
    `SELECT payload->>'entity' AS label
     FROM proposal_change
     WHERE proposal_id = $1 AND status = 'pending'
       AND payload->>'kind' IN ('check', 'derivation', 'vocabulary')
     ORDER BY seq`,
    [session.proposalId],
  );
  return rows.map((r) => `- ${r.label}`);
}

export interface DistilledAxiom {
  id: string;
  label: string;
  confidence: number;
}

/** Runs `axiom.propose` over the checkpoint window; survivors of the Phase 5
 *  gate (`scoreAxiomCandidate`, which includes flagged-but-pending candidates)
 *  stage as pending changes on the session's one proposal — exactly the path
 *  a confirmed claim stages through, no new table, no second gate. Guarded by
 *  its own copy of `checkpointIfDue`'s due-check, so it composes with a caller
 *  that has not already fetched the utterance count. */
export async function draftAxiomsIfDue(
  x: Executor,
  sessionId: string,
): Promise<DistilledAxiom[]> {
  const utterances = await listUtterances(x, sessionId);
  if (!shouldCheckpoint(utterances.length)) return [];
  const session = await getSessionMeta(x, sessionId);
  if (session === null) return [];
  const { undistilledUtterances } = await import("@/lib/store/interviews");
  const [undistilled, claims, existingDrafts] = await Promise.all([
    undistilledUtterances(x, sessionId),
    claimsForSession(x, sessionId),
    pendingAxiomDrafts(x, session),
  ]);
  if (undistilled.length === 0) return [];
  const sourceText = transcriptText(undistilled);
  const ontologyContext = await ontologySlice(axiomSeeds(session.topic, claims), x);
  const rendered = await renderPrompt("axiom.propose", {
    source_text: sourceText,
    ontology_slice: ontologyContext,
    existing_axioms: renderDraftAxioms(existingDrafts),
  });
  // NO TOOLS, declared as `tools: []` in the prompt rather than left to the
  // default, because it is a decision and not an omission. Three reasons, none of
  // them "tools are hard": `ontologySlice` above is already retrieval, seeded by
  // this session's own confirmed entities, so a lookup would fetch what the slice
  // just fetched; this runs buffered on `complete()`, where a twenty-second lookup
  // reports to nobody; and it runs INSIDE the checkpoint, ahead of the SME's next
  // reply, so every extra step is latency a human is sitting through.
  const principal = await resolvePrincipalForUser(session.createdBy, x);
  const { text: raw } = await complete(rendered.meta.tier, rendered.text, x, {
    surface: "axiom.propose",
    principal,
  });
  const parsed = usableItems(parseModelJson(raw), "axioms", AxiomCandidateSchema);

  const out: DistilledAxiom[] = [];
  for (const candidate of parsed.items) {
    const outcome = await scoreAxiomCandidate(x, sourceText, candidate);
    const proposalId = await ensureProposal(x, session);
    /*
     * A rejected candidate is STAGED as rejected, carrying the reason, rather
     * than dropped. `scoreAxiomCandidate` already computes a `reviewNote` and
     * nothing read it: the row, the note and the event all vanished, so a
     * steward saw no trace of a candidate the model proposed and the engine
     * refused. That is the same gap the ingest read path had, and the argument
     * is the same one: the surface exists to tell a human why.
     */
    await addProposalChange(
      proposalId,
      {
        entity: candidate.label,
        kind: candidate.kind,
        tag: "ADD",
        note: candidate.body,
        quote: candidate.quote,
        confidence: candidate.confidence,
        ...(outcome.status === "pending"
          ? {}
          : {
              status: "rejected" as const,
              reviewNote: outcome.reviewNote ?? "Refused by the axiom compiler.",
            }),
      },
      x,
    );
    if (outcome.status !== "pending") continue;
    // ponytail: the label stands in for a database id — nothing downstream
    // reads this record by id yet (no axiom SSE event, §19.9 non-goals). Add
    // the same "SELECT id … ORDER BY seq DESC LIMIT 1" trailing read
    // `actOnClaim` uses if a caller ever needs the real proposal_change id.
    out.push({
      id: candidate.label,
      label: candidate.label,
      confidence: candidate.confidence,
    });
  }
  return out;
}

/* ── ontology resolution at confirmation — src/lib/store/resolve.ts ── */

/** Mints the session's one proposal, lazily, on the first claim actually confirmed. */
async function ensureProposal(x: Executor, session: SessionMeta): Promise<string> {
  if (session.proposalId !== null) return session.proposalId;
  const { internTerm } = await import("@/lib/db/terms");
  const { iri } = await import("@/lib/store/triples");
  const { randomUUID } = await import("node:crypto");
  const id = randomUUID();
  const branch = `urn:weave:branch:interview-${session.id}`;
  const graphId = await internTerm(x, iri(branch));
  await x.query(
    `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
     VALUES ($1, $2, $3, $4, $5, 'today')`,
    [
      id,
      graphId,
      `Interview: ${session.topic}`,
      session.createdBy,
      `Claims elicited from an interview with ${session.subject} on "${session.topic}".`,
    ],
  );
  await setSessionProposal(x, session.id, id);
  return id;
}

export interface ClaimResult {
  id: string;
  status: "pending" | "confirmed" | "rejected";
  sentence: string;
  note?: string;
}

/**
 * The one place a claim leaves `interview_claim` and either becomes a staged
 * `proposal_change` or a documented rejection. ABSOLUTE RULE: a claim naming a
 * kind or connector the ontology does not define never reaches
 * `addProposalChange` — it is rejected here, with the reason recorded, exactly
 * like `src/lib/ingest/extract.ts`'s `scoreCandidate` treats the same case.
 */
export async function actOnClaim(
  x: Executor,
  sessionId: string,
  claimId: string,
  action: ClaimAction,
): Promise<ClaimResult | null> {
  const claim = await getClaim(x, sessionId, claimId);
  if (claim === null || claim.status !== "pending") return null;

  if (action.action === "reject") {
    const note = action.note ?? "Rejected by the SME.";
    await rejectClaimRow(x, claimId, note);
    return { id: claimId, status: "rejected", sentence: claim.text, note };
  }

  const kindIri = await lookupDefined(x, claim.payload.kind, `${W}kindId`);
  if (kindIri === null) {
    const note = `References "${claim.payload.kind}", which the ontology does not define — not staged.`;
    await rejectClaimRow(x, claimId, note);
    return { id: claimId, status: "rejected", sentence: claim.text, note };
  }
  const connectorIri = await lookupDefined(x, claim.payload.predicate, `${W}connectorId`);
  if (connectorIri === null) {
    const note = `References "${claim.payload.predicate}", which the ontology does not define — not staged.`;
    await rejectClaimRow(x, claimId, note);
    return { id: claimId, status: "rejected", sentence: claim.text, note };
  }

  const session = await getSessionMeta(x, sessionId);
  if (session === null) return null;
  const subjectIri = await resolveEntity(x, claim.payload.subject, claim.payload.kind);
  const objectEntity = await lookupByLabel(x, claim.payload.object);
  const object =
    objectEntity === null
      ? ({ type: "literal", value: claim.payload.object } as const)
      : ({ type: "iri", value: objectEntity } as const);
  const sentence = await renderClaimSentence(
    { s: subjectIri, p: connectorIri, o: object.value },
    x,
  );

  const proposalId = await ensureProposal(x, session);
  await addProposalChange(
    proposalId,
    {
      entity: claim.payload.subject,
      kind: claim.payload.kind,
      tag: "ADD",
      note: sentence,
      triples: [{ op: "add", s: subjectIri, p: connectorIri, o: object }],
    },
    x,
  );
  const { rows } = await x.query<{ id: string }>(
    // addProposalChange's own RETURNING has no id (public/openapi.json's frozen
    // ProposalChangeSchema doesn't carry one) — this is the same transaction, so
    // "the row just inserted" is unambiguous.
    `SELECT id FROM proposal_change WHERE proposal_id = $1 ORDER BY seq DESC LIMIT 1`,
    [proposalId],
  );
  // Same transaction as the INSERT above, so "the row just inserted" is
  // unambiguous — nothing else can have raced it onto this proposal's changes.
  const proposalChangeId = rows[0].id;
  await confirmClaimRow(x, claimId, proposalChangeId);
  return { id: claimId, status: "confirmed", sentence };
}

/**
 * One narrative pass over the whole transcript, staged as a PAGE_UPSERT on the
 * SAME proposal claims land on — a mixed changeset, deliberately  * binding decision). ponytail: an inline prompt, not a `prompts/*.md` asset — the
 * task explicitly allows this for the one-shot finish narrative; upgrade path is
 * a `interview.narrative.md` prompt asset the moment this needs eval coverage.
 */
export async function finishSession(
  x: Executor,
  sessionId: string,
): Promise<string | null> {
  const session = await getSessionMeta(x, sessionId);
  if (session === null) return null;
  const utterances = await listUtterances(x, sessionId);
  const claims = await claimsForSession(x, sessionId);
  const confirmed = claims.filter((c) => c.status === "confirmed");
  const confirmedText =
    confirmed.map((c) => `- ${c.text}`).join("\n") || "(none confirmed)";
  const prompt =
    `Write a short wiki page (markdown) summarising what was learned in an interview ` +
    `about "${session.topic}" with ${session.subject}, using the technique ${session.technique}. ` +
    `Confirmed facts:\n${confirmedText}\n\n` +
    `Transcript:\n${transcriptText(utterances)}\n\n${STYLE_BLOCK}\n\n` +
    `Return markdown only, no commentary.`;
  const principal = await resolvePrincipalForUser(session.createdBy, x);
  const { text: draft } = await completeProse("fast", prompt, undefined, {
    surface: "interview.narrative",
    principal,
  });

  if (session.proposalId !== null) {
    await addProposalChange(
      session.proposalId,
      {
        entity: session.topic,
        kind: "Wiki page",
        tag: "PAGE",
        note: draft.trim(),
      },
      x,
    );
  }
  await markSessionComplete(x, sessionId);
  return draft.trim();
}

export const TECHNIQUE_IS_EXPERIMENTAL = (t: Technique): boolean =>
  EXPERIMENTAL_TECHNIQUES.has(t);

/** ClaimRow (store shape) → InterviewClaimSchema (wire shape), band computed once here. */
export function toInterviewClaim(claim: ClaimRow): InterviewClaim {
  return {
    id: claim.id,
    sentence: claim.text,
    confidence: claim.confidence,
    band: confidenceBand(claim.confidence),
    technique: claim.technique,
    utterance: claim.utteranceRef,
    status: claim.status,
    note: claim.note ?? undefined,
  };
}

/** GET /interviews/sessions/\{id\} — full transcript + claim cards for a live session. */
export async function sessionDetail(
  x: Executor,
  sessionId: string,
): Promise<SessionDetail | null> {
  const session = await getSessionMeta(x, sessionId);
  if (session === null) return null;
  const [utterances, claims] = await Promise.all([
    listUtterances(x, sessionId),
    claimsForSession(x, sessionId),
  ]);
  return {
    id: session.id,
    topic: session.topic,
    technique: session.technique,
    experimental: EXPERIMENTAL_TECHNIQUES.has(session.technique),
    status: session.status,
    transcript: utterances.map((u) => ({ who: u.speaker, text: u.text })),
    claims: claims.map(toInterviewClaim),
  };
}
