import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { enqueue } from "@/lib/jobs/boss";
import { UploadDocumentSchema, type IngestDocumentsResponse } from "@/lib/schemas/ingest";
import { createIngestDocument, listIngestDocuments } from "@/lib/store/ingest";

const MD_TXT = new Set(["md", "txt"]);
const PDF_DOCX = new Set(["pdf", "docx"]);

function formatOf(filename: string): "md" | "txt" | "pdf" | "docx" | null {
  const ext = filename.split(".").pop()?.toLowerCase();
  if (ext === undefined) return null;
  if (MD_TXT.has(ext) || PDF_DOCX.has(ext)) return ext as "md" | "txt" | "pdf" | "docx";
  return null;
}

/**
 * GET /api/v1/ingest/documents — every uploaded source, status and review-budget
 * counts derived in the store's own query (never stored, per every other slice).
 */
export const GET = withChaos(async (): Promise<Response> => {
  const documents = await listIngestDocuments();
  const body: IngestDocumentsResponse = { documents };
  return Response.json(body);
});

/**
 * POST /api/v1/ingest/documents — upload one document and enqueue its extraction.
 *
 * md/txt carry usable text today. pdf/docx are accepted (the upload itself is not
 * refused — a Steward should see the file listed, honestly marked, rather than a
 * bounced request) but staged `unsupported-format-yet`: no extraction library is
 * installed, and the P5 handoff was explicit that P5 may add none. ponytail: the
 * upgrade path is a real pdf/docx-to-text extractor behind a dependency decision —
 * until then this is an honest "not yet", not a silent no-op.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = UploadDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The upload did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const { filename } = parsed.data;
  const format = formatOf(filename);
  if (format === null) {
    return problem("validationFailed", {
      detail: `'${filename}' has no recognised extension — expected .md, .txt, .pdf or .docx.`,
      instance,
    });
  }
  const isText = "text" in parsed.data;
  if (isText !== MD_TXT.has(format)) {
    return problem("validationFailed", {
      detail: isText
        ? `'${filename}' (.${format}) must be uploaded as contentBase64, not text.`
        : `'${filename}' (.${format}) must be uploaded as text, not contentBase64.`,
      instance,
    });
  }

  const actor = await sessionActor(req);
  const documentId = await createIngestDocument({
    filename,
    format,
    text: "text" in parsed.data ? parsed.data.text : null,
    status: PDF_DOCX.has(format) ? "unsupported-format-yet" : "pending",
    error: PDF_DOCX.has(format)
      ? `Weave cannot yet extract text from .${format} — this upload is recorded but ` +
        `will not produce candidate facts until a pdf/docx extractor is added.`
      : null,
    createdBy: actor,
  });

  if (MD_TXT.has(format)) {
    await enqueue("ingest.extract", { documentId });
  }

  return Response.json(
    { id: documentId },
    { status: 201, headers: { Location: `/api/v1/ingest/documents/${documentId}` } },
  );
});
