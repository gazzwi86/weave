"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Members: queries the members slice and PATCHes role changes with
 * an `Idempotency-Key`. The key is stable per (member, role) intent — retrying
 * the same change replays the stored response server-side
 * (`idempotency-replayed: true`) instead of re-applying it; a different
 * intent gets a fresh key.
 *
 * Invite/revoke go through the organization plugin's own endpoints
 * (POST /api/v1/members/invite, DELETE /api/v1/members/invitations/{id}) — a
 * real `invitation` row and real mail, not template-local state. `["members"]`
 * already carries pending invites as `status: "invited"` rows (the store
 * merges them in), so a successful mutation just invalidates the query rather
 * than patching the cache by hand.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsMembersTemplate } from "@ui/templates/settings/SettingsMembersTemplate";

import { ApiError, api, toProblem } from "@/lib/api/client";
import type { Member } from "@/lib/schemas/members";

import { useGates } from "../../useGates";

export default function SettingsMembersRoute() {
  const gates = useGates();
  const queryClient = useQueryClient();
  // Idempotency demo: one key per intent, remembered so a retry replays.
  const keys = useRef(new Map<string, string>());

  const query = useQuery({
    queryKey: ["members"],
    queryFn: () => api<Member[]>("/api/v1/members"),
  });

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) => {
      const intent = `${id}:${role}`;
      const key = keys.current.get(intent) ?? crypto.randomUUID();
      keys.current.set(intent, key);
      return api<Member>(`/api/v1/members/${id}`, {
        method: "PATCH",
        headers: { "Idempotency-Key": key },
        body: JSON.stringify({ role }),
      });
    },
  });

  const inviteMutation = useMutation({
    mutationFn: ({ email, role }: { email: string; role: string }) =>
      api(`/api/v1/members/invite`, {
        method: "POST",
        body: JSON.stringify({ email, role }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["members"] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) =>
      api(`/api/v1/members/invitations/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["members"] });
    },
  });

  if (query.isPending) return <LoadingPane label="Loading members" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  // Same `you: true` row `useGates()` reads, off the same `["members"]` query —
  // costs no extra request. Threaded through as the caller's own role so the
  // template can apply `canManageMember`'s target-aware rule per row.
  const actorRole = query.data.data.find((m) => m.you === true)?.role;

  return (
    <SettingsMembersTemplate
      gates={gates}
      actorRole={actorRole}
      members={query.data.data}
      // MemberRoleSchema's four assignable roles — "owner,steward" is the
      // bootstrap grant, readable on a member but never handed out.
      roleOptions={["owner", "steward", "contributor", "reader"]}
      onRoleChange={(id, role) => {
        roleMutation.mutate({ id, role });
      }}
      onInvite={async (email, role) => {
        try {
          await inviteMutation.mutateAsync({ email, role });
          return undefined;
        } catch (error) {
          return error instanceof ApiError
            ? (error.problem.detail ?? error.problem.title)
            : "Could not send the invite.";
        }
      }}
      onRevokeInvite={(id) => {
        revokeMutation.mutate(id);
      }}
    />
  );
}
