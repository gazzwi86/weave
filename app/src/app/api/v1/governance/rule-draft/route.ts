import { z } from "zod";

import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { complete, NoModelKeyError, unfence } from "@/lib/ai/complete";
import { withChaos } from "@/lib/chaos";
import { STYLE_BLOCK } from "@/lib/prose/validate";
import { renderPrompt } from "@/lib/prompts";
import { compileShape, ShaclError } from "@/lib/shacl";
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
    const graph = await loadGraph();
    const rendered = await renderPrompt("governance.shape", {
      // Braces are neutralised because the loader refuses a prompt that still
      // holds `{{…}}` after rendering, and the description is user text.
      rule_description: parsed.data.description.replaceAll("{{", "{ {"),
      kinds: kindLines(graph.kinds),
      style_block: STYLE_BLOCK,
    });
    const drafted = await complete(rendered.meta.tier, rendered.text);
    const reply = ModelReplySchema.safeParse(JSON.parse(unfence(drafted.text)));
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

    // The gate: the same compiler that runs the seeded shapes reads this one. An
    // invented prefix, a path expression or a junk severity throws here.
    // ponytail: the engine executes sh:minCount and sh:hasValue only
    // (lib/shacl/shapes.ts), so the probe pins the path and the severity and the
    // component is checked against the drawer's own list. Ceiling: the other five
    // components go unchecked until shapes are stored as SHACL RDF and a real
    // engine validates them, which that file already names as its upgrade path.
    try {
      compileShape({
        id: draft.name,
        target_kind: draft.target_kind,
        severity: draft.severity.toLowerCase(),
        constraint_: `sh:path ${draft.path} · sh:minCount 1`,
        message: draft.message,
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
    if (e instanceof NoModelKeyError) {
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
