/*
 * Better Auth's whole HTTP surface, mounted at /api/auth/*.
 *
 * Outside /api/v1 on purpose: that prefix is the frozen BFF contract described by
 * public/openapi.json (one endpoint per page need), and Better Auth's endpoints are
 * upstream's, not ours to describe there.
 */
import { toNextJsHandler } from "better-auth/next-js";

import { getAuth } from "@/lib/auth";

// getAuth() rather than a module-level instance: see the comment in @/lib/auth.
export const GET = (request: Request): Promise<Response> =>
  toNextJsHandler(getAuth()).GET(request);
export const POST = (request: Request): Promise<Response> =>
  toNextJsHandler(getAuth()).POST(request);
