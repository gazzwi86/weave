"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * The signed-in chrome container: owns the TanStack Query client, fetches the
 * notifications slice from the BFF, derives every displayed number/bucket from
 * that data, and wires navigation callbacks into the WorkspaceShell template.
 * No markup beyond the template render (lint-enforced).
 * ────────────────────────────────────────────────────────────────────────────
 */
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import {
  WorkspaceShell,
  type WorkspaceNotificationGroup,
  type WorkspaceNotificationItem,
} from "@ui/templates/workspace-shell/WorkspaceShell";
import {
  AUDIT_SIDEBAR,
  CONSTITUTION_SIDEBAR,
  ITEM_ROUTES,
  SETTINGS_SIDEBAR,
  itemIdForPath,
  sidebarItemLabel,
  type SidebarConfig,
} from "@ui/templates/workspace-shell/workspaceNav";

import { api } from "@/lib/api/client";
import { authClient } from "@/lib/auth/client";
import type { Notification, NotificationsResponse } from "@/lib/schemas/notifications";

/** Rail section for a pathname; everything not Activity/Settings is Constitution. */
function sectionForPath(pathname: string): { id: string; sidebar: SidebarConfig } {
  if (pathname.startsWith("/activity")) return { id: "audit", sidebar: AUDIT_SIDEBAR };
  if (pathname.startsWith("/settings"))
    return { id: "settings", sidebar: SETTINGS_SIDEBAR };
  return { id: "constitution", sidebar: CONSTITUTION_SIDEBAR };
}

/** Rail-section id → its landing route. */
const SECTION_ROUTES: Record<string, string> = {
  constitution: "/overview",
  audit: "/activity",
  settings: "/settings",
};

const CATEGORY_ICON = { approval: "git", budget: "gauge", system: "shield" } as const;
const CATEGORY_TONE = { approval: "accent", budget: "warn", system: "danger" } as const;

/** Day bucket for a relative timestamp, the way the mock's flyout groups rows. */
function bucketOf(when: string): string {
  if (when.includes("yesterday")) return "Yesterday";
  if (when.includes("day")) return "Earlier";
  return "Today";
}

/** Derive the flyout's day-bucketed rows from the BFF's flat item list. */
function groupNotifications(
  items: readonly Notification[],
): WorkspaceNotificationGroup[] {
  const buckets = new Map<string, WorkspaceNotificationItem[]>();
  for (const n of items) {
    const label = bucketOf(n.when);
    const rows = buckets.get(label) ?? [];
    rows.push({
      id: n.id,
      icon: CATEGORY_ICON[n.category],
      tone: CATEGORY_TONE[n.category],
      title: n.title,
      body: n.body,
      when: n.when,
      read: n.read,
    });
    buckets.set(label, rows);
  }
  return [...buckets.entries()].map(([label, rows]) => ({ label, items: rows }));
}

function WorkspaceChrome({ children }: Readonly<{ children: ReactNode }>) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  /*
   * The AUTHORITATIVE session check. src/proxy.ts only sees whether a session
   * cookie exists — this asks the server, so an expired, revoked or forged cookie
   * still lands here as `null` and bounces. It also supplies the identity the
   * topbar shows, which used to come from whichever /api/v1/members row was
   * flagged `you` — a fixture, not a signed-in user.
   */
  const { data: session, isPending: sessionPending } = authClient.useSession();
  useEffect(() => {
    if (!sessionPending && session === null) router.replace("/sign-in");
  }, [sessionPending, session, router]);

  const notifQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api<NotificationsResponse>("/api/v1/notifications"),
  });
  // Both mutations persist per-member read-state server-side (migration 0015) and
  // invalidate the one query key every notification surface reads, so the bell,
  // the flyout and /notifications can never disagree about what is unread.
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

  // Everything displayed is DERIVED: the unread count and read flags from the BFF's
  // own per-member state, flyout groups from the item list, the breadcrumb from the
  // nav config + route. If the notifications slice fails (chaos!), the chrome
  // degrades to an empty bell rather than erroring.
  const items = notifQuery.data?.data.items ?? [];
  const unreadCount = notifQuery.data?.data.unread ?? 0;
  const section = sectionForPath(pathname);
  const activeItemId = itemIdForPath(pathname);
  const crumb =
    activeItemId === undefined
      ? undefined
      : sidebarItemLabel(section.sidebar, activeItemId);
  const breadcrumb = pathname.startsWith("/notifications")
    ? ["Notifications"]
    : [section.sidebar.title, ...(crumb === undefined ? [] : [crumb])];

  const navigateToItem = (id: string) => {
    const route = ITEM_ROUTES[id] as string | undefined;
    if (route !== undefined) router.push(route);
    // ponytail: unbuilt screens (ce-strategy) are a no-op until their routes land.
  };

  return (
    <WorkspaceShell
      activeSectionId={section.id}
      activeItemId={activeItemId}
      sidebar={section.sidebar}
      breadcrumb={breadcrumb}
      user={{
        name: session?.user.name ?? "Workspace member",
        email: session?.user.email ?? "",
      }}
      unreadCount={unreadCount}
      notifications={groupNotifications(items)}
      onNavigateSection={(id) => {
        const route = SECTION_ROUTES[id] as string | undefined;
        if (route !== undefined) router.push(route);
      }}
      onSelectItem={navigateToItem}
      onPaletteOpen={() => undefined}
      onNotificationNavigate={(id) => {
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
      onViewAllNotifications={() => {
        router.push("/notifications");
      }}
      onMarkAllRead={() => {
        markAllRead.mutate();
      }}
      onProfile={() => {
        router.push("/settings/profile");
      }}
      onSignOut={() => {
        // Await the revocation before navigating: sign out and route in parallel
        // and the cookie can outlive the redirect, at which point the proxy waves
        // the browser straight back into the workspace.
        void authClient.signOut().then(() => {
          router.refresh();
          router.push("/sign-in?signed-out=1");
        });
      }}
    >
      {children}
    </WorkspaceShell>
  );
}

export default function WorkspaceLayout({ children }: Readonly<{ children: ReactNode }>) {
  // retry: false — TanStack's default 3 retries silently absorb single chaos
  // faults, making the documented CHAOS error-pane demos unreachable. The BFF
  // is in-process; failures here are injected on purpose and should surface.
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceChrome>{children}</WorkspaceChrome>
    </QueryClientProvider>
  );
}
