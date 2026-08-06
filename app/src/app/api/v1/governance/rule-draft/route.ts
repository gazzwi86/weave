import { z } from "zod";

import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { complete, isAiConfigError, unfenceJson } from "@/lib/ai/complete";
import { sessionPrincipal } from "@/lib/api/handler";
import { withChaos } from "@/lib/chaos";
import { STYLE_BLOCK } from "@/lib/prose/validate";
import { renderPrompt } from "@/lib/prompts";
import { renderShape, ShaclError } from "@/lib/shacl";
import {
  ConstraintTypeSchema,
  RuleDraftRequestSchema,
  type RuleDraftResponse,
} from "@/lib/schemas/governance";
import { KindIdSchema } from "@/lib/schemas/graph";
import { loadGraph } from "@/lib/store";

/**
 * POST /api/v1/governance/rule-draft — a plain-language rule in, a draft SHACL
 * shape out (§10 P5 decisions; prompts/governance.shape.md). It replaced a canned
 * heuristic that pattern-matched the word `classification`.
 *
 * Three boundaries, all deliberate:
 *
 * 1. The draft only fills the rule drawer's form. The steward edits it and presses
 *    `Commit rule`. Nothing AI-derived writes itself, ever (.SPEC.md §10).
 * 2. Model output is untrusted input (§11.4 rule 1): it clears a zod schema and
 *    then the SHACL compiler that executes the seeded shapes, so a shape the
 *    engine cannot parse is a refusal here rather than junk in the editor.
 * 3. The description is a steward's prose reaching a model, so it lands in one
 *    labelled slot at the end of the prompt and its output can do nothing but
 *    fill a form a human reviews: the same containment ingest relies on.
 */

/** The model's own field names — snake_case, as the prompt asks for them. */
const ModelDraftSchema = z.object({
  name: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/),
  target_kind: KindIdSchema,
  path: z.string().min(3).max(120),
  constraint_type: ConstraintTypeSchema,
  severity: z.enum(["Violation", "Warning", "Info"]),
  message: z.string().min(1).max(400),
});

/** Either a draft or an honest refusal — the prompt offers exactly these two. */
const ModelReplySchema = z.union([
  z.object({ cannot_draft: z.string().min(1).max(400) }),
  ModelDraftSchema,
]);

/** `field: Field — a column in a dataset.` — the ids the draft may target. */
function kindLines(kinds: Record<string, { label: string; description: string }>) {
  return Object.entries(kinds)
    .map(([id, kind]) => `- ${id}: ${kind.label} — ${kind.description}`)
    .join("\n");
}

export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = RuleDraftRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The rule description did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  try {
    const principal = await sessionPrincipal(req);
    const graph = await loadGraph();
    const rendered = await renderPrompt("governance.shape", {
      // Braces are neutralised because the loader refuses a prompt that still
      // holds `{{…}}` after rendering, and the description is user text.
      rule_description: parsed.data.description.replaceAll("{{", "{ {"),
      kinds: kindLines(graph.kinds),
      style_block: STYLE_BLOCK,
    });
    const drafted = await complete(rendered.meta.tier, rendered.text, undefined, {
      surface: "governance.rule-draft",
      principal,
    });
    const reply = ModelReplySchema.safeParse(JSON.parse(unfenceJson(drafted.text)));
    if (!reply.success) {
      return problem("validationFailed", {
        detail: "The drafted shape did not validate against the rule drawer's fields.",
        instance,
        errors: zodIssuesToErrors(reply.error.issues),
      });
    }
    if ("cannot_draft" in reply.data) {
      return problem("validationFailed", {
        detail: `No shape was drafted: ${reply.data.cannot_draft}`,
        instance,
      });
    }
    const draft = reply.data;

    // sh:Info is never storable — `axiom.severity` (migration 0024_axioms.sql,
    // formerly `shacl_shape.severity`) only ever allowed violation/warning. The
    // old gate (shapes.ts's `compileShape`) accepted "info" and let it fail
    // later at commit; refused here instead, which is a bugfix, not a new limit.
    if (draft.severity === "Info") {
      return problem("validationFailed", {
        detail:
          "sh:Info shapes cannot be committed yet — only Violation or Warning severities.",
        instance,
      });
    }

    // The gate: the same renderer that turns seeded shapes into SHACL RDF reads
    // this one (render.ts, shared with seed.mjs/backfill-shapes.mjs). An invented
    // prefix, a path expression or an unsupported constraint component throws here.
    try {
      renderShape({
        id: draft.name,
        targetKind: draft.target_kind,
        targetLabel: draft.name,
        path: draft.path,
        severity: draft.severity === "Violation" ? "violation" : "warning",
        constraint: `sh:path ${draft.path} · sh:minCount 1`,
        message: draft.message,
        source: null,
        note: null,
      });
    } catch (e) {
      if (!(e instanceof ShaclError)) throw e;
      return problem("validationFailed", {
        detail: `The drafted shape does not parse as SHACL: ${e.message}`,
        instance,
      });
    }

    const body: RuleDraftResponse = {
      draft: {
        name: draft.name,
        targetKindId: draft.target_kind,
        path: draft.path,
        constraintType: draft.constraint_type,
        severity: draft.severity,
        message: draft.message,
      },
      // prov:SoftwareAgent, the P5 pattern: the draft is machine-written, the rule
      // is human-committed, and the drawer says so before anyone presses commit.
      agent: {
        name: "Weave agent",
        type: "SoftwareAgent",
        // The model that actually answered, not a frontmatter wish: the tier
        // resolves to whatever Settings → Models selected.
        model: drafted.model,
        prompt: `${rendered.meta.name} v${String(rendered.meta.version)}`,
      },
    };
    return Response.json(body);
  } catch (e) {
    if (isAiConfigError(e)) {
      return problem("validationFailed", { detail: e.message, instance });
    }
    if (e instanceof SyntaxError) {
      return problem("validationFailed", {
        detail: "The model answered with something other than JSON.",
        instance,
      });
    }
    throw e;
  }
});
