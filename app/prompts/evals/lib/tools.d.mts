import type { z } from "zod";

/** One fixture-backed tool, as declared beside its registry twin. */
export interface FixtureTool {
  description: string;
  schema: z.ZodObject<z.ZodRawShape>;
  run: (args: never, snapshot: unknown) => Promise<unknown>;
}

/** One tool in the shape the loop hands a provider. */
export interface LoopTool {
  description: string;
  schema: z.ZodObject<z.ZodRawShape>;
  jsonSchema: unknown;
  execute: (args: Record<string, unknown>) => Promise<string>;
}

export declare const FIXTURE_GRAPH: string;
export declare const FIXTURE_TOOLS: Record<string, FixtureTool>;
export declare const TOOL_SCHEMAS: Record<string, z.ZodObject<z.ZodRawShape>>;
export declare function fixtureTools(
  names: readonly string[],
  ttlPath?: string,
): Promise<Record<string, LoopTool>>;
