---
type: Pattern
title: "Frontend — Next.js 15 Server Page + shadcn/ui Client Form (typescript)"
description: "Golden pattern for the app's UI: a Server Component fetches initial data server-side (same-container BFF, Better Auth session), and a 'use client' island renders a shadcn/ui form wired with react-hook-form + zod, calling the app's own route handlers, fully accessible (labels/aria/data-testid). No secret or business logic ever runs client-side."
tags: [standards, patterns, frontend, typescript]
timestamp: 2026-07-01
resource: docs/standards/patterns/frontend/nextjs-shadcn-component.md
topic: frontend
stack: typescript
---

# Frontend: Next.js 15 Server Page + shadcn/ui Client Form (typescript)

**ADVISORY**: reference pattern. No command enforces this document.

**Deployment model:** the app ships as a **single Next.js 15 App Router container** (deployed to
AWS Fargate), running a normal per-request server. There is no static export and no separate
backend. The Next.js **route handlers are the API** (see
[`nextjs-route-handler.md`](nextjs-route-handler.md)). A page Server Component can fetch
server-side directly (reading the Better Auth session from cookies) since it runs per-request,
not at build time.

## Intent

The page is a **Server Component**: it reads the Better Auth session, fetches the initial data
server-side, and renders the shell plus a small `'use client'` island for interactive editing.
The client island owns form state via `react-hook-form` + a `zod` resolver (matching the
server-side zod/SHACL validation contract) and posts back to the app's own route handler. The
browser never holds a service credential. The browser sends Better Auth's session cookie
automatically.
Renders a shadcn/ui form with correct labels, `aria-*`, and `data-testid` selectors (the only
selector E2E uses).

```tsx
// app/projects/[projectId]/settings/page.tsx  — Server Component (no 'use client')
import { getProjectSettings } from "@/lib/services/projects";
import { requireSession } from "@/lib/auth/server";
import { ProjectSettingsForm } from "./ProjectSettingsForm";

export default async function ProjectSettingsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const session = await requireSession(); // redirects to sign-in if absent
  const initialData = await getProjectSettings(projectId, session);

  return (
    <main className="mx-auto max-w-2xl p-6" data-testid="project-settings-page">
      <h1 className="text-2xl font-semibold tracking-tight">
        Project settings
      </h1>
      <ProjectSettingsForm projectId={projectId} initialData={initialData} />
    </main>
  );
}
```

```tsx
// app/projects/[projectId]/settings/ProjectSettingsForm.tsx  — Client Component
"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

const FormSchema = z.object({
  displayName: z.string().min(1, "Name is required").max(120),
  description: z.string().max(2000),
});
type FormValues = z.infer<typeof FormSchema>;

interface Props {
  projectId: string;
  initialData: FormValues;
}

// No explicit return-type annotation: Next/React infer it. Do NOT annotate `React.JSX.Element`
// without importing React — referencing the `React` UMD global inside a module is ts(2686).
export function ProjectSettingsForm({ projectId, initialData }: Props) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: initialData,
  });

  async function onSubmit(values: FormValues): Promise<void> {
    // The browser holds no credential of its own — the Better Auth session cookie is sent
    // automatically by `fetch`. The route handler re-validates and enforces RBAC/SHACL.
    const res = await fetch(`/api/v1/projects/${projectId}/settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (!res.ok) {
      setError("root", { message: await extractMessage(res) }); // surfaced in a role="alert" region below
    }
  }

  return (
    // Wrap the promise-returning handler so the void-returning onSubmit prop is not a
    // no-misused-promises violation under the type-checked lint gate.
    <form
      onSubmit={(e) => void handleSubmit(onSubmit)(e)}
      noValidate
      aria-busy={isSubmitting}
      className="mt-6 space-y-4"
      data-testid="project-settings-form"
    >
      <div className="space-y-2">
        <Label htmlFor="displayName">Display name</Label>
        <Input
          id="displayName"
          data-testid="settings-display-name"
          aria-invalid={errors.displayName ? true : undefined}
          aria-describedby={
            errors.displayName ? "displayName-error" : undefined
          }
          {...register("displayName")}
        />
        {errors.displayName ? (
          <p
            id="displayName-error"
            role="alert"
            className="text-sm text-destructive"
            data-testid="settings-display-name-error"
          >
            {errors.displayName.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          data-testid="settings-description"
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={
            errors.description ? "description-error" : undefined
          }
          {...register("description")}
        />
        {errors.description ? (
          <p
            id="description-error"
            role="alert"
            className="text-sm text-destructive"
            data-testid="settings-description-error"
          >
            {errors.description.message}
          </p>
        ) : null}
      </div>

      {errors.root ? (
        <p
          role="alert"
          className="text-sm text-destructive"
          data-testid="settings-form-error"
        >
          {errors.root.message}
        </p>
      ) : null}

      <Button
        type="submit"
        disabled={isSubmitting}
        data-testid="settings-submit"
      >
        {isSubmitting ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}

async function extractMessage(res: Response): Promise<string> {
  // Render only the safe, human-readable message the error envelope carries — never a raw
  // error object, stack, or PII.
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    if (typeof body.error?.message === "string") return body.error.message;
  } catch {
    // fall through to the generic message below
  }
  return "Could not save changes. Please try again.";
}
```

**Why**

- The Server Component runs per-request in the single container, so it can safely read the
  Better Auth session and fetch initial data server-side: no client-side loading flash for the
  first render, and no secret ever needs to reach the browser to do it.
- The child is the minimal `'use client'` island. It owns form state via `react-hook-form`
  and validates via `zodResolver(FormSchema)`, matching the server-side zod/SHACL contract so
  the client and server validate the same shape.
- `defaultValues` seeds the form from the server-fetched data: no extra client fetch, no
  `useEffect`, so `react-hooks/exhaustive-deps` has nothing to flag.
- No explicit `React.JSX.Element` return type: annotating the `React` namespace without importing
  it is **ts(2686)** ("`React` refers to a UMD global … in a module"). Let Next infer, or
  `import type { JSX } from 'react'` and annotate `JSX.Element`.
- Accessibility: every input has a real `<Label htmlFor>`. **Both** fields link their error with
  `aria-describedby` + `aria-invalid` and announce it via `role="alert"`. `aria-busy` reflects the
  in-flight submit. This satisfies the WCAG 2.1 AA / axe-zero gate.
- `data-testid` is present on the page, form, each field, each error, and the submit: the only
  selector E2E may use.

**Security**

- **No static service token in the browser.** Auth is the Better Auth session cookie
  (`HttpOnly`/`Secure`/`SameSite`), attached automatically by the browser's `fetch`: never a
  long-lived `Bearer <static token>` and never a secret interpolated into a request.
- The client never trusts itself: `onSubmit` posts to the app's own route handler, which
  **re-validates and enforces RBAC** (403, audited, see `audit-immutability.md`) and SHACL
  (422). Client-side zod is UX, not a control.
- The form reads errors through `extractMessage`, which pulls only the safe human-readable
  `error.message` from the response envelope. It never renders raw error objects, stacks, or PII.
- `noValidate` hands validation to zod/RHF (consistent messaging) rather than the browser.

**Anti-patterns**

- Fetching per-user data only on the client when the Server Component could fetch it
  server-side on first render: this causes an avoidable loading flash.
- Embedding a static service token or any secret value in a client-side request. That is a
  forbidden auth shape and (in a client bundle) leaks.
- Annotating `: React.JSX.Element` / `: Promise<React.JSX.Element>` without importing React:
  ts(2686) UMD-global-in-module. Drop the annotation or `import type { JSX } from 'react'`.
- `onSubmit={handleSubmit(onSubmit)}`: the promise-returning handler trips
  `@typescript-eslint/no-misused-promises`. Wrap as `onSubmit={(e) => void handleSubmit(onSubmit)(e)}`.
- Placeholder text as the only label, colour-only error signalling, or wiring aria on one field but
  not the other: each fails WCAG 2.1 AA.
- Selecting elements by class/tag/text in E2E instead of `data-testid`.
- Treating client-side zod as the authorisation/validation boundary. The route handler must
  re-check.
