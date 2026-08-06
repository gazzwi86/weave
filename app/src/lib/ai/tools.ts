/**
 * The INTERNAL exposure of the graph tools: the same bodies an external MCP client
 * reaches (`src/lib/tools/registry.ts`), shaped for a model call.
 *
 * THE SHAPE IS THE AI SDK'S. `modelTools` returns
 * `{ [name]: { description, inputSchema, execute } }` — exactly one `ToolSet` entry
 * per tool, spreadable straight into `generateText({ tools })`. The SDK's `tool()`
 * helper only adds type inference, so nothing here imports `ai`: this file compiles
 * and its tests run whether or not the SDK is installed yet, and the integration is
 * one argument at the call site (see the note on `modelTools`).
 *
 * LEAST PRIVILEGE PER PROMPT. `modelTools(ctx, names)` takes the subset a prompt
 * declares. It throws on an unknown name and on a WRITE tool, so a prompt cannot
 * quietly acquire the power to stage changes: §4's "every AI-derived change stages
 * as a proposal, never auto-merged" is a rule, and the surfaces that stage have
 * their own reviewed path.
 */
import { z } from "zod";

import { GRAPH_TOOLS, runTool, type ToolContext, type ToolName } from "../tools/registry";

/**
 * How many characters of tool output go back into the model's context. A
 * `neighborhood` or `search` answer that is fine for a screen is not fine for a 14B
 * window, and the result is fed back verbatim on the next turn.
 * ponytail: one flat character budget rather than a token count. Characters need no
 * tokeniser and err on the safe side (~4 chars per token). Upgrade path is the
 * provider's own tokeniser the day a tool result has to fill a known fraction of a
 * known window.
 */
export const MODEL_RESULT_BUDGET = 6000;

/** The arrays worth trimming: the value itself if it is one, else its array fields. */
function arrayFields(value: unknown): [string, unknown[]][] {
  if (Array.isArray(value)) return [["results", value]];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).filter((e): e is [string, unknown[]] =>
    Array.isArray(e[1]),
  );
}

const trim = (value: unknown, keep: number): unknown => {
  if (Array.isArray(value)) return value.slice(0, keep);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, keep) : v]),
  );
};

const notice = (fields: [string, unknown[]][], keep: number): string =>
  `[truncated: ${fields
    .map(
      ([name, items]) =>
        `${name} ${String(Math.min(keep, items.length))} of ${String(items.length)}`,
    )
    .join(", ")}. Narrow the query for the rest.]`;

/**
 * Serialises a tool result for a model, within `budget`.
 *
 * A truncated result ALWAYS says so, on its own last line, and names how much it
 * dropped per field. A model that cannot tell a complete answer from a clipped one
 * will report the clipped one as complete, which is the failure this exists to stop.
 */
export function forModel(value: unknown, budget = MODEL_RESULT_BUDGET): string {
  const whole = JSON.stringify(value);
  if (whole.length <= budget) return whole;
  const fields = arrayFields(value);
  for (let keep = 32; keep >= 1; keep = Math.floor(keep / 2)) {
    const body = JSON.stringify(trim(value, keep));
    if (body.length + 1 <= budget) return `${body}\n${notice(fields, keep)}`;
  }
  // Nothing left to trim: one huge scalar (a wiki page body, say). Clip it and say so.
  return `${whole.slice(0, budget)}\n[truncated: the result did not fit ${String(budget)} characters. Ask for less.]`;
}

/** One AI SDK `ToolSet` entry. Structural on purpose: no `ai` import, see the header. */
export interface ModelTool {
  description: string;
  inputSchema: z.ZodObject<z.ZodRawShape>;
  execute: (args: Record<string, unknown>) => Promise<string>;
}

/**
 * One real tool call this model run made, for a caller (`insights/suggest.ts`) that
 * needs to know what the model actually fetched — not what it claims to have fetched.
 * Only successful calls are worth recording: a refusal or a miss proves nothing was
 * found, so there is nothing a citation could safely point at.
 */
export interface ToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  value: unknown;
}

/** Every tool a model may call at all: the registry's read half. */
export const MODEL_CALLABLE: ToolName[] = (Object.keys(GRAPH_TOOLS) as ToolName[]).filter(
  (name) => GRAPH_TOOLS[name].access === "read",
);

/**
 * What a prompt gets when it names no subset. Every model-callable tool EXCEPT
 * `may_i`, which costs two SHACL passes plus a fixpoint run per call: a model that
 * can reach it on any turn will reach it on most of them. It stays callable, so a
 * prompt whose job is "would this change be legal" asks for it by name and pays
 * that cost on purpose. This is a budget decision, not an access decision: the
 * access boundary is read against write, and it lives in the registry.
 */
export const MODEL_DEFAULT: ToolName[] = MODEL_CALLABLE.filter(
  (name) => name !== "may_i",
);

/**
 * The one name check, shared by `modelTools` and by the PROMPT LOADER
 * (src/lib/prompts/index.ts). A prompt declares its own `tools:` list, and the
 * loader runs this over it so a typo or a write tool dies when the asset is read
 * rather than when a model call is already in flight — the same stance the rest
 * of the frontmatter takes.
 *
 * @throws when the name is unknown, or names a write tool.
 */
export function assertModelTool(name: string): ToolName {
  if (!(name in GRAPH_TOOLS)) throw new Error(`No such graph tool: '${name}'.`);
  const tool = GRAPH_TOOLS[name as ToolName];
  if (tool.access !== "read") {
    throw new Error(
      `'${name}' is a write tool and is not model-callable: AI-derived changes stage through the proposal path, not a tool call.`,
    );
  }
  return name as ToolName;
}

/**
 * The tools for one model call, bound to one caller.
 *
 * INTEGRATION POINT. `complete()`/`streamComplete()` (src/lib/ai/complete.ts) pass
 * the returned record straight through as `generateText({ tools })`, with the
 * context built from the request's session user. A caller with no principal is not
 * refused here: `runTool` refuses each CALL, so the refusal reaches the model as a
 * readable sentence and the transcript records what was attempted.
 *
 * @param ctx - who is calling, and on what executor.
 * @param names - the subset a prompt declares. Defaults to `MODEL_DEFAULT`.
 * @param onCall - optional sink for every SUCCESSFUL call, in call order. A caller
 * that needs to trust something beyond the precomputed pack it started with (see
 * `insights/suggest.ts`) reads this instead of re-parsing the model's own claims.
 */
export function modelTools(
  ctx: ToolContext,
  names: readonly string[] = MODEL_DEFAULT,
  onCall?: (call: ToolCallRecord) => void,
): Record<string, ModelTool> {
  return Object.fromEntries(
    names.map(assertModelTool).map((name) => {
      const def = GRAPH_TOOLS[name];
      return [
        name,
        {
          description: def.description,
          inputSchema: z.object(def.inputSchema),
          execute: async (args: Record<string, unknown>) => {
            const result = await runTool(def, args, ctx);
            if (result.ok) onCall?.({ name, args, value: result.value });
            return result.ok ? forModel(result.value) : result.detail;
          },
        },
      ];
    }),
  );
}
