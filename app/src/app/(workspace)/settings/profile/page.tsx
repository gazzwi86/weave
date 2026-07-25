"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Profile & preferences: identity is derived from the members
 * slice (`you: true`). Sign-out fakes the session ending and returns to the
 * auth surface (mock only — no real auth).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsProfileTemplate } from "@ui/templates/settings/SettingsProfileTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { Member } from "@/lib/schemas/members";


export default function SettingsProfileRoute() {
  const router = useRouter();
  const query = useQuery({
    queryKey: ["members"],
    queryFn: () => api<Member[]>("/api/v1/members"),
  });

  if (query.isPending) return <LoadingPane label="Loading profile" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const you = query.data.data.find((m) => m.you === true);

  return (
    <SettingsProfileTemplate
      user={{
        name: you?.name ?? "Workspace member",
        email: you?.email ?? "",
        initials: you?.initials ?? "?",
        workspaceRole: you?.role ?? "Member",
        rolePreset: "Founder / GM",
      }}
      onSignOut={() => {
        router.push("/sign-in?signed-out=1");
      }}
      onSave={() => {
        // ponytail: role preset has no persistence endpoint yet — template toasts.
      }}
    />
  );
}
