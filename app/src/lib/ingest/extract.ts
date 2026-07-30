/**
 * The `ingest.extract` job (.SPEC.md §10 MVP item 8 / .P5-HANDOFF.md): document text
 * -> candidate facts -> ONE staged proposal per source (P5 binding decision).
 *
 * ABSOLUTE RULE, restated because this is the file that could violate it: nothing
 * extracted here is ever applied to the graph directly. Every candidate becomes a
 * `proposal_change` row on a branch a human reviews; a candidate this module cannot
 * trust (an undefined kind/connector, or a quote that is not actually in the
 * document) is staged as a REJECTED row with no branch quads at all — see
 * `src/lib/store/proposals.ts`'s `stage()`, which short-circuits before writing
 * anything when `status: "rejected"`.
 */
import { z } from "zod";

import { captureAnchor } from "@/lib/annotation/anchor";
import { complete } from "@/lib/ai/anthropic";
import { withTransaction, type Executor } from "@/lib/db/pool";
import { registerJobHandler } from "@/lib/jobs/boss";
import { renderPrompt } from "@/lib/prompts";
import type { NewChange, StagedTerm } from "@/lib/schemas/proposals";
import {
  findIngestDocument,
  openIngestProposal,
  rejectedClaimsForDocument,
  setIngestProposal,
  setIngestStatus,
} from "@/lib/store/ingest";
import { addProposalChange } from "@/lib/store/proposals";
import { ontologySummary } from "@/lib/store/ontology";
import { renderClaimSentence } from "@/lib/store/readability";
import { B, MAIN_GRAPH, RDFS, W, slug } from "@/lib/store/triples";

const CandidateSchema = z.object({
  subject: z.string().min(1),
  predicate: z.string().min(1),
  object: z.string().min(1),
  kind: z.string().min(1),
  quote: z.string().min(1),
  confidence: z.number().min(0).max(1),
  unknown_type: z.string().optional(),
});
type Candidate = z.infer<typeof CandidateSchema>;

const ExtractionSchema = z.object({ candidates: z.array(CandidateSchema) });

/** Model output sometimes arrives fenced — same unwrap as src/app/api/v1/ask/route.ts. */
function unfence(text: string): string {
  const t = text.trim();
  return t.startsWith("```")
    ? t
        .replace(/^```\w*\n/, "")
        .replace(/\n?```$/, "")
        .trim()
    : t;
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

/** A labelled subject that ALSO carries `markerPredicate` — "is this a kind/connector". */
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

/** Existing entity by label, or the stable IRI a new one gets — proposals.ts's own scheme. */
async function resolveEntity(x: Executor, label: string, kind: string): Promise<string> {
  const found = await lookupByLabel(x, label);
  return found ?? `${B}${slug(kind)}/${slug(label)}`;
}

interface Outcome {
  change: NewChange;
}

/**
 * Pre-scores ONE candidate against the SHACL vocabulary — the review-budget rule
 * (.P5-HANDOFF.md): a candidate referencing an undefined kind/connector, or a quote
 * that does not verbatim appear in the document, auto-rejects with no quads written.
 */
async function scoreCandidate(
  x: Executor,
  documentText: string,
  c: Candidate,
): Promise<Outcome> {
  const base = { entity: c.subject, kind: c.kind, tag: "ADD" as const };
  const reject = (reviewNote: string): Outcome => ({
    change: {
      ...base,
      note: `${c.subject} — ${c.predicate} → ${c.object}`,
      quote: c.quote,
      confidence: c.confidence,
      status: "rejected",
      reviewNote,
    },
  });

  if (c.unknown_type !== undefined) {
    return reject(
      `References ${c.unknown_type}, which the ontology does not define — propose the type first.`,
    );
  }
  if (captureAnchor(documentText, c.quote) === null) {
    return reject("Quote not found verbatim in the source text — likely fabricated.");
  }
  const kindIri = await lookupDefined(x, c.kind, `${W}kindId`);
  if (kindIri === null) {
    return reject(
      `References ${c.kind}, which the ontology does not define — propose the type first.`,
    );
  }
  const connectorIri = await lookupDefined(x, c.predicate, `${W}connectorId`);
  if (connectorIri === null) {
    return reject(
      `References ${c.predicate}, which the ontology does not define — propose the type first.`,
    );
  }

  const subjectIri = await resolveEntity(x, c.subject, c.kind);
  const objectEntity = await lookupByLabel(x, c.object);
  const object: StagedTerm =
    objectEntity === null
      ? { type: "literal", value: c.object }
      : { type: "iri", value: objectEntity };

  const note = await renderClaimSentence(
    { s: subjectIri, p: connectorIri, o: object.value },
    x,
  );

  return {
    change: {
      ...base,
      note,
      quote: c.quote,
      confidence: c.confidence,
      status: "pending",
      triples: [{ op: "add", s: subjectIri, p: connectorIri, o: object }],
    },
  };
}

interface ExtractJobData {
  documentId: string;
}

/**
 * Runs one extraction: renders the prompt, calls the model, stages every candidate
 * into ONE new proposal. Exported (not just registered) so the route/tests can await
 * it directly instead of round-tripping through pg-boss.
 */
export async function runIngestExtraction(documentId: string): Promise<void> {
  const doc = await findIngestDocument(documentId);
  if (doc === null) return; // the document vanished; nothing to extract
  if (doc.doc_text === null) {
    await setIngestStatus(documentId, "failed", "No extractable text for this document.");
    return;
  }
  const text = doc.doc_text;
  await setIngestStatus(documentId, "extracting", null);
  try {
    const [summary, rejected] = await Promise.all([
      ontologySummary(),
      rejectedClaimsForDocument(documentId),
    ]);
    const rendered = await renderPrompt("ingest.extract", {
      document_text: text,
      ontology_summary: summary,
      rejected_claims: JSON.stringify(rejected),
    });
    const raw = await complete(rendered.meta.model, rendered.text);
    const parsed = ExtractionSchema.parse(JSON.parse(unfence(raw)) as unknown);

    await withTransaction(async (tx) => {
      const proposalId = await openIngestProposal(
        tx,
        documentId,
        doc.filename,
        doc.created_by,
      );
      for (const candidate of parsed.candidates) {
        const { change } = await scoreCandidate(tx, text, candidate);
        await addProposalChange(proposalId, change, tx);
      }
      await setIngestProposal(documentId, proposalId, tx);
    });
    // After the COMMIT, never inside it — projectWrite replays what is committed
    // (same rule addProposalChange follows for its own single-change transaction).
    const { projectWrite } = await import("@/lib/sparql/sync");
    await projectWrite();
    await setIngestStatus(documentId, "done", null);
  } catch (e) {
    await setIngestStatus(
      documentId,
      "failed",
      e instanceof Error ? e.message : String(e),
    );
  }
}

registerJobHandler("ingest.extract", async (data) => {
  await runIngestExtraction((data as ExtractJobData).documentId);
});
