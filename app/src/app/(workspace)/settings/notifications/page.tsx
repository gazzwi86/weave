"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Notifications: GET/PATCH /api/v1/settings/notification-preferences
 * (migrations/0015, src/lib/store/settings.ts's `notificationPreferencesSlice`/
 * `setNotificationPreference`). Self-service — every signed-in member manages
 * their own preferences, so this container needs no gates.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsNotificationsTemplate } from "@ui/templates/settings/SettingsNotificationsTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { NotificationPreferences } from "@/lib/schemas/notification-preferences";

const QUERY_KEY = ["settings", "notification-preferences"];

export default function SettingsNotificationsRoute() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () =>
      api<NotificationPreferences>("/api/v1/settings/notification-preferences"),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api<NotificationPreferences>("/api/v1/settings/notification-preferences", {
        method: "PATCH",
        body: JSON.stringify({ id, enabled }),
      }),
    onSuccess: (res) => {
      queryClient.setQueryData(QUERY_KEY, res);
    },
  });

  if (query.isPending) return <LoadingPane label="Loading notification preferences" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  return (
    <SettingsNotificationsTemplate
      prefs={query.data.data}
      onToggle={(id, enabled) => {
        toggleMutation.mutate({ id, enabled });
      }}
    />
  );
}
