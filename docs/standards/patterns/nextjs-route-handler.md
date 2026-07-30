---
type: Pattern
title: "API — Next.js 15 App Router Route Handler (typescript)"
description: "Golden pattern for an App Router route.ts handler: TS strict, zod-validated body/params, typed NextResponse, a single error envelope, no secrets on the client."
tags: [standards, patterns, api, typescript]
timestamp: 2026-07-01
resource: docs/standards/patterns/api/nextjs-route-handler.md
topic: api
stack: typescript
---

# API: Next.js 15 App Router Route Handler (typescript)

**ADVISORY**: reference pattern. No command enforces this document.

**Deployment model:** the Next.js app is the **single BFF**. App Router route handlers under
`app/api/**/route.ts` are the application's primary API surface. They run inside the same
container as the UI (no separate backend service). Because a handler may read secrets it pins
`runtime = 'nodejs'` (never edge).

## Intent

A Next.js 15 App Router route handler (`app/api/**/route.ts`) is a server-only
boundary. It must: validate every input with zod before touching a service, return a
typed `NextResponse`, map failures to a **single error envelope**,
honour the status-code contract (`422` = SHACL/validation,
`403` = RBAC denial, `429` = rate/quota with `Retry-After`), and never leak a secret,
stack trace, or PII into the response. Business logic lives in a service module, not the
handler. The handler stays under the 50-line budget and under cyclomatic 10.

```ts
// app/api/v1/projects/[projectId]/nodes/route.ts
import { type NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

export const runtime = "nodejs";

// -- error envelope ------------------------------------------------------------
interface ErrorEnvelope {
  error: {
    code: string; // stable snake_case slug — clients branch on this, never message
    message: string; // human-readable, never contains secrets/PII
    status: number;
    details?: unknown;
    request_id: string;
  };
}

class ServiceError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

function envelope(
  err: ServiceError,
  requestId: string,
): NextResponse<ErrorEnvelope> {
  const headers =
    err.status === 429
      ? { "Retry-After": "30", "X-Request-Id": requestId }
      : { "X-Request-Id": requestId };
  return NextResponse.json(
    {
      error: {
        code: err.code,
        message: err.message,
        status: err.status,
        details: err.details,
        request_id: requestId,
      },
    },
    { status: err.status, headers },
  );
}

// -- schemas: validate at the boundary ----------------------------------------
const ParamsSchema = z.object({ projectId: z.string().uuid() });

const CreateNodeSchema = z.object({
  kindIri: z.string().url(), // weave:PascalCase class IRI, resolved via GET /api/ontology/types
  label: z.string().min(1).max(200),
  properties: z.record(z.string(), z.unknown()).default({}),
});
type CreateNode = z.infer<typeof CreateNodeSchema>;

interface NodeResponse {
  id: string;
  kindIri: string;
  label: string;
}

// -- handler: thin; delegates to the service ----------------------------------
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ projectId: string }> }, // Next.js 15: params is async
): Promise<NextResponse<NodeResponse | ErrorEnvelope>> {
  const requestId = req.headers.get("x-request-id") ?? randomUUID();

  const params = ParamsSchema.safeParse(await ctx.params);
  if (!params.success) {
    return envelope(
      new ServiceError(
        "invalid_path",
        "projectId must be a UUID",
        400,
        params.error.flatten(),
      ),
      requestId,
    );
  }

  const body = CreateNodeSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    // 422: well-formed transport, failed validation contract
    return envelope(
      new ServiceError(
        "validation_failed",
        "Request body failed validation",
        422,
        body.error.flatten(),
      ),
      requestId,
    );
  }

  try {
    const node = await createNode(params.data.projectId, body.data, requestId);
    return NextResponse.json(node, {
      status: 201,
      headers: { "X-Request-Id": requestId },
    });
  } catch (err) {
    return envelope(toServiceError(err), requestId);
  }
}

function toServiceError(err: unknown): ServiceError {
  if (err instanceof ServiceError) return err;
  // Never surface the raw error/stack to the client.
  return new ServiceError(
    "internal_error",
    "An unexpected error occurred",
    500,
  );
}

// Stub — real impl lives in a service module, injected/imported, never inline here.
declare function createNode(
  projectId: string,
  input: CreateNode,
  requestId: string,
): Promise<NodeResponse>;
```

**Why**

- `safeParse` on both the async `params` and the JSON body keeps all validation at the
  boundary: nothing unvalidated reaches `createNode`. In Next.js 15 `ctx.params` is a
  `Promise`. `await` it before parsing.
- One `ErrorEnvelope` shape (`{ error: { code, message, status, details?, request_id } }`)
  so clients branch on the stable `code` slug, never on `message` text.
- The status-code contract is explicit: `400` malformed path, `422` failed validation
  (well-formed but breaks a constraint, the SHACL surface returns the same), `429` carries
  `Retry-After`, `201` returns the created resource. RBAC denials from the service surface as
  `403` (audited server-side, see `audit-immutability.md`).
- Every response echoes `X-Request-Id` so a UI error pivots to the trace/audit entry.
- The handler stays thin (well under 50 lines, cyclomatic < 10). Business logic belongs
  in a service module.

**Security**

- `route.ts` runs **only** on the server. The handler reads secrets (values from the
  secret store, OAuth client secrets) here and never serialises them into the response
  body or a client component's props.
- `toServiceError` collapses any non-`ServiceError` into a generic `internal_error` 500: no
  stack trace, DSN, token, or PII ever reaches the client. `message` is human-readable only.
- The handler validates and types input before use: no `any`, no unchecked `req.json()`.
  A malformed body resolves to `null` and fails `safeParse` rather than throwing.
- `runtime = 'nodejs'` keeps this off the edge so Node-only secret retrieval works. Never
  move a secret-reading handler to the edge runtime.

**Anti-patterns**

- Returning a `{ detail: ... }` or a bare `{ error: string }` shape: this breaks the single
  envelope contract.
- Trusting `ctx.params` synchronously (Next.js 14 shape). In 15 it is a Promise. Unawaited
  use is a type error under strict.
- Doing DB/SPARQL/service work inline in the handler: this pushes it over the complexity/line
  budget and mixes the boundary with business logic.
- Leaking `err.message` or `err.stack` from an unknown error straight into the response.
- Omitting `Retry-After` on a `429`, or using `200` for a create instead of `201`.
