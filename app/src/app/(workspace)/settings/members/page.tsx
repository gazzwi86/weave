"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Members: queries the members slice and PATCHes role changes with
 * an `Idempotency-Key`. The key is stable per (member, role) intent — retrying
 * the same change replays the stored response server-side
 * (`idempotency-replayed: true`) instead of re-applying it; a different
 * intent gets a fresh key. Invites/removals are template-local demo state
 * (the BFF has no create/delete member endpoints).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsMembersTemplate } from "@ui/templates/settings/SettingsMembersTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { Member } from "@/lib/schemas/members";

import { useGates } from "../../useGates";

export default function SettingsMembersRoute() {
  const gates = useGates();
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

  if (query.isPending) return <LoadingPane label="Loading members" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  return (
    <SettingsMembersTemplate
      gates={gates}
      members={query.data.data}
      // MemberRoleSchema's four assignable roles — "owner,steward" is the
      // bootstrap grant, readable on a member but never handed out.
      roleOptions={["owner", "steward", "contributor", "reader"]}
      onRoleChange={(id, role) => {
        roleMutation.mutate({ id, role });
      }}
    />
  );
}
