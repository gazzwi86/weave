"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Notifications route: one query against the notifications slice; rows map to
 * the template with a per-id presentation map (the JSON stores content only).
 * Read state is server-side and per member (migration 0015): navigating a row
 * PATCHes it read, mark-all-read POSTs the bulk endpoint, and both invalidate
 * the ["notifications"] query the workspace chrome's bell reads too — so a
 * reload, or the bell in the topbar, can never disagree with this page. Row
 * links resolve against the routes that exist — the rest no-op until their
 * screens land.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import {
  NotificationsTemplate,
  type NotificationIconName,
  type NotificationTone,
} from "@ui/templates/notifications/NotificationsTemplate";
import { ITEM_ROUTES } from "@ui/templates/workspace-shell/workspaceNav";

import { api, toProblem } from "@/lib/api/client";
import type { NotificationsResponse } from "@/lib/schemas/notifications";

/** Per-id icon/tone presentation — the mock's `.ni` chips. */
const PRESENTATION: Record<
  string,
  { icon: NotificationIconName; tone?: NotificationTone } | undefined
> = {
  "n-interview-kitchen-prep": { icon: "msg", tone: "model" },
  "n-shape-violation": { icon: "shield", tone: "danger" },
  "n-proposal-review": { icon: "git", tone: "build" },
  "n-budget-80": { icon: "gauge", tone: "warn" },
  "n-terms-unconfirmed": { icon: "book", tone: "model" },
  "n-import-staged": { icon: "upload", tone: "model" },
  "n-invite-accepted": { icon: "user", tone: "member" },
};

export default function NotificationsRoute() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api<NotificationsResponse>("/api/v1/notifications"),
  });
  const markRead = useMutation({
    mutationFn: (id: string) =>
      api(`/api/v1/notifications/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ read: true }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });
  const markAllRead = useMutation({
    mutationFn: () => api("/api/v1/notifications/read-all", { method: "POST" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  if (query.isPending) return <LoadingPane label="Loading notifications" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const items = query.data.data.items;
  const rows = items.map((n) => ({
    id: n.id,
    category: n.category,
    read: n.read,
    title: n.title,
    body: n.body,
    context: n.context,
    when: n.when,
    icon: PRESENTATION[n.id]?.icon ?? "bell",
    tone: PRESENTATION[n.id]?.tone,
  }));

  return (
    <NotificationsTemplate
      notifications={rows}
      onNavigate={(id) => {
        markRead.mutate(id);
        const target = items.find((n) => n.id === id);
        const route =
          target === undefined
            ? undefined
            : (ITEM_ROUTES[target.link.sub] as string | undefined);
        if (route !== undefined && target !== undefined)
          router.push(
            target.link.tab === undefined ? route : `${route}?tab=${target.link.tab}`,
          );
      }}
      onMarkAllRead={() => {
        markAllRead.mutate();
      }}
    />
  );
}
