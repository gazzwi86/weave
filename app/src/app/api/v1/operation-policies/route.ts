import { withChaos } from "@/lib/chaos";
import { operationPolicies } from "@/lib/store";

/**
 * GET /api/v1/operation-policies — every seeded `weave:Task`'s operation
 * policy (plan §19.4). Ungated read: the agent-permissions matrix and the
 * `operation_policy` MCP tool both read through this same slice.
 */
export const GET = withChaos(async (): Promise<Response> =>
  Response.json(await operationPolicies()),
);
