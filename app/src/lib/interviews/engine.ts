/**
 * The interview session engine: turn-taking, checkpoint claim distillation, claim
 * confirmation (staging onto the session's one proposal) and the finish-time
 * narrative. Nothing here ever writes to the published graph — every confirmed
 * claim becomes a `proposal_change` a steward reviews (.SPEC.md §4, restated in
 * src/lib/store/proposals.ts and src/lib/ingest/extract.ts, which this file's
 * confirm path deliberately mirrors for the same reason: one resolution rule for
 * "does the ontology define this kind/connector", not two).
 *
 * AGENT SDK FINDING (ponytail — see .notes-interviews.md for the long version):
 * `@anthropic-ai/claude-agent-sdk` was evaluated and rejected, so it is not a
 * dependency here. It shells out to a `claude-code` CLI binary
 * (`pathToClaudeCodeExecutable` in sdk.mjs) rather than calling the API in-process.
 * A Next.js route handler is not a place to spawn and manage a child process per
 * request, and the existing `complete()` single-shot wrapper already has a proven
 * mock path (`vi.hoisted` in ask/route.test.ts). So the probing loop below is a
 * plain `complete()` call per turn, not the Agent SDK. Upgrade path: the SDK
 * becomes worth it the day a turn needs its OWN tool calls (e.g. querying the
 * graph mid-conversation rather than being handed a pre-computed graph_context) —
 * until then it is a bigger dependency for the same one-shot completion.
 */
import { complete, type OnChunk, streamComplete, unfenceJson } from "@/lib/ai/complete";
import type { Executor } from "@/lib/db/pool";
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
import { ontologySummary } from "@/lib/store/ontology";
import { renderClaimSentence } from "@/lib/store/readability";
import { B, MAIN_GRAPH, RDFS, W, slug } from "@/lib/store/triples";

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
 * The technique skeleton is rendered ONCE per session and reused as every probe
 * turn's `technique_stage` — .SPEC.md's "technique body = session skeleton; the
 * agent probes freely inside it" reads as one skeleton governing the whole
 * conversation, not a cursor this engine advances stage-by-stage.
 * ponytail: no stage cursor. Ceiling: the model must infer its own progress
 * through the skeleton from the transcript each turn. Upgrade path: store
 * `current_stage` on interview_session and pass only that stage's text.
 */
async function techniqueSkeleton(
  session: SessionMeta,
  graphContext: string,
): Promise<string> {
  const rendered = await renderPrompt(`interview.technique.${session.technique}`, {
    topic: session.topic,
    graph_context: graphContext,
  });
  return rendered.text;
}

/**
 * One AI turn: probe prompt in, model reply out, stored as the next utterance.
 * With `onChunk` the reply is streamed as it is written — the SME is sitting in
 * front of it, and on a local model the turn takes 10–120s. Without it the
 * buffered call runs, because the opening turn has nobody watching yet.
 */
async function nextAiTurn(
  x: Executor,
  session: SessionMeta,
  onChunk?: OnChunk,
): Promise<UtteranceRow> {
  const [utterances, graphContext] = await Promise.all([
    listUtterances(x, session.id),
    ontologySummary(x),
  ]);
  const skeleton = await techniqueSkeleton(session, graphContext);
  const probe = await renderPrompt("interview.probe", {
    technique_stage: skeleton,
    transcript: transcriptText(utterances),
    graph_context: graphContext,
    // ponytail: no open-thread tracking yet — every probe re-reads the full
    // transcript instead, which is the fallback the prompt itself allows
    // ("threads opened but not yet followed" is empty rather than untracked).
    open_threads: "(not tracked yet)",
  });
  const { text: reply } =
    onChunk === undefined
      ? await complete(probe.meta.tier, probe.text)
      : await streamComplete(probe.meta.tier, probe.text, onChunk);
  return appendUtterance(x, session.id, "ai", reply.trim());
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
  onChunk?: OnChunk,
): Promise<UtteranceRow> {
  const session = await getSessionMeta(x, sessionId);
  if (session === null) throw new Error(`No interview session '${sessionId}'`);
  return nextAiTurn(x, session, onChunk);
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
const ClaimsSchema = z.object({ claims: z.array(CandidateClaimSchema) });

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
  const { text: raw } = await complete(rendered.meta.tier, rendered.text);
  const parsed = ClaimsSchema.parse(JSON.parse(unfenceJson(raw)) as unknown);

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

/** Runs a checkpoint distillation if the utterance count just crossed a boundary. */
export async function checkpointIfDue(
  x: Executor,
  sessionId: string,
): Promise<DistilledClaim[]> {
  const utterances = await listUtterances(x, sessionId);
  if (!shouldCheckpoint(utterances.length)) return [];
  const undistilled = await import("@/lib/store/interviews").then((m) =>
    m.undistilledUtterances(x, sessionId),
  );
  return distillClaims(x, sessionId, undistilled);
}

/* ── ontology resolution at confirmation — mirrors src/lib/ingest/extract.ts ── */

async function lookupDefined(
  x: Executor,
  label: string,
  markerPredicate: string,
): Promise<string | null> {
  const { rows } = await x.query<{ iri: string }>(
    `SELECT st.lexical AS iri
     FROM quad q
     JOIN term gt ON gt.id = q.g AND gt.lexical = $1
     JOIN term pt ON pt.id = q.p AND pt.lexical = $2
     JOIN term ot ON ot.id = q.o AND lower(ot.lexical) = lower($3)
     JOIN term st ON st.id = q.s
     JOIN quad marker ON marker.s = q.s AND marker.g = q.g
     JOIN term markerP ON markerP.id = marker.p AND markerP.lexical = $4
     LIMIT 1`,
    [MAIN_GRAPH, `${RDFS}label`, label, markerPredicate],
  );
  return rows[0]?.iri ?? null;
}

async function lookupByLabel(x: Executor, label: string): Promise<string | null> {
  const { rows } = await x.query<{ iri: string }>(
    `SELECT st.lexical AS iri
     FROM quad q
     JOIN term gt ON gt.id = q.g AND gt.lexical = $1
     JOIN term pt ON pt.id = q.p AND pt.lexical = $2
     JOIN term ot ON ot.id = q.o AND lower(ot.lexical) = lower($3)
     JOIN term st ON st.id = q.s
     LIMIT 1`,
    [MAIN_GRAPH, `${RDFS}label`, label],
  );
  return rows[0]?.iri ?? null;
}

async function resolveEntity(x: Executor, label: string, kind: string): Promise<string> {
  const found = await lookupByLabel(x, label);
  return found ?? `${B}${slug(kind)}/${slug(label)}`;
}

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
  const { text: draft } = await completeProse("fast", prompt);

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
