import type { ToolTranscript } from "./checks.mjs";
import type { LoopTool } from "./tools.mjs";

export declare class NoProviderConnectedError extends Error {}
export declare class ModelUnavailableError extends Error {}

export declare const MAX_STEPS: number;

export declare function resolveRoute(
  tier: string | undefined,
  pinnedModel?: string,
): Promise<{ model: string; provider: string; baseUrl: string | null }>;

export declare function complete(
  tier: string | undefined,
  pinnedModel: string | undefined,
  prompt: string,
): Promise<string>;

export declare function completeWithTools(
  tier: string | undefined,
  pinnedModel: string | undefined,
  prompt: string,
  tools: Record<string, LoopTool>,
): Promise<ToolTranscript>;

export declare function unfence(text: string): string;
export declare function unfenceJson(text: string): string;
