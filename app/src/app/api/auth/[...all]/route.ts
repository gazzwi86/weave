/*
 * Better Auth's whole HTTP surface, mounted at /api/auth/*.
 *
 * Outside /api/v1 on purpose: that prefix is the frozen BFF contract described by
 * public/openapi.json (one endpoint per page need), and Better Auth's endpoints are
 * upstream's, not ours to describe there.
 */
import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/lib/auth";

export const { GET, POST } = toNextJsHandler(auth);
