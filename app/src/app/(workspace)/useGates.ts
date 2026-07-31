"use client";

/*
 * ── CONTAINER HELPER ────────────────────────────────────────────────────────
 * The one place the browser asks "what may this person do?". Every workspace
 * container calls `useGates()` and hands the answer to its template as a plain
 * `Gates` prop, so the views stay pure and their disabled states are one line
 * in a story.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";

import {
  aiConfigured,
  GATE_REASONS,
  type Capability,
  type Gates,
} from "@ui/templates/permissions";

import { api } from "@/lib/api/client";
import { can, type Permission } from "@/lib/auth/access";
import type { Member } from "@/lib/schemas/members";
import type { ModelsConfig } from "@/lib/schemas/models";

/** Each gated control, and the matrix permission the server checks for it. */
const PERMISSION_OF: Record<Capability, Permission> = {
  stage: "graph:stage",
  merge: "graph:merge",
  publish: "graph:publish",
  shape: "governance:shape",
  glossary: "glossary:create",
  glossaryConfirm: "glossary:confirm",
  interview: "interview:run",
  members: "member:update",
  workspace: "settings:manage",
  models: "settings:manage",
  types: "governance:shape",
  // Every role that can sign in holds graph:read (Reader), so this entry never
  // actually gates anything — see Capability["ask"]'s doc comment.
  ask: "graph:read",
};

const CAPABILITIES = Object.keys(PERMISSION_OF) as Capability[];

/**
 * The reasons to show for everything the signed-in role may NOT do; `{}` when it
 * may do everything.
 *
 * OPEN WHILE UNKNOWN. Until the role resolves, nothing is gated — an Owner must
 * not watch their own buttons flicker from disabled to enabled on every
 * navigation, and a control wrongly left live for ~50ms is refused by
 * `requirePermission` exactly as it was before this existed. The server is the
 * boundary; this is honesty about it.
 */
export function useGates(): Gates {
  /*
   * THE CALLER'S OWN ROLE, from the row GET /api/v1/members marks `you: true`
   * (src/lib/store/members.ts). It is the real `member.role` — the same
   * comma-separated column `sessionRole()` reads on the server before it 403s —
   * so the interface and the boundary read one value, not two.
   *
   * Same query key the Members screen uses, so this costs one request per
   * session no matter how many surfaces ask.
   */
  const { data } = useQuery({
    queryKey: ["members"],
    queryFn: () => api<Member[]>("/api/v1/members"),
    staleTime: 5 * 60 * 1000,
  });
  const role = data?.data.find((m) => m.you === true)?.role;

  if (role === undefined) return {};
  return Object.fromEntries(
    CAPABILITIES.filter((c) => !can(role, PERMISSION_OF[c])).map((c) => [
      c,
      GATE_REASONS[c],
    ]),
  );
}

/**
 * Workspace-wide "no model key" precondition (.SPEC.md §7's connect-key state) —
 * the second source `withKeyGate` (permissions.ts) merges into a `Gates` object,
 * alongside the role source above.
 *
 * `undefined` while `/api/v1/models-config` hasn't resolved: OPEN WHILE UNKNOWN,
 * the same rule `useGates()` applies to the role, for the same reason — a
 * control briefly live is refused server-side exactly as before, but a control
 * that flickers disabled on every navigation is a regression.
 *
 * Same query key every AI-surface container already fetches for its
 * `ConnectKeyNotice` band, so this costs no extra request.
 */
export function useAiKeyMissing(): boolean | undefined {
  const { data } = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });
  return data === undefined ? undefined : !aiConfigured(data.data.providers);
}
