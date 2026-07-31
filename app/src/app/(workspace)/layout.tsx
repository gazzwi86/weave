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
import { useCallback, useEffect, useState, type ReactNode } from "react";

import type { ExploreStats } from "@ui/templates/explore/ExploreTemplate";
import { CommandPaletteHost } from "@ui/templates/workspace-shell/CommandPaletteHost";
import { ExploreStatsProvider } from "@ui/templates/workspace-shell/ExploreStatsBridge";
import {
  WorkspaceShell,
  type TopbarExploreControls,
  type WorkspaceNotificationGroup,
  type WorkspaceNotificationItem,
} from "@ui/templates/workspace-shell/WorkspaceShell";
import { WorkspaceNameProvider } from "@ui/templates/workspace-shell/WorkspaceNameContext";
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
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { Notification, NotificationsResponse } from "@/lib/schemas/notifications";
import type { Workspace } from "@/lib/schemas/workspace";
import type { WikiListResponse } from "@/lib/schemas/wiki";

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

/** Palette row ids are `<kind>:<value>` — pages/actions route or trigger a
 *  drawer, entities/wiki deep-link via the same `?select=`/`?page=` params
 *  the rest of the app already uses. A module-level function, not a closure
 *  inside WorkspaceChrome, so its branching doesn't count against that
 *  component's own complexity budget. */
function resolvePaletteSelection(
  id: string,
  actions: {
    push: (href: string) => void;
    openNewEntity: () => void;
    openNewRelationship: () => void;
  },
): void {
  const [kind, ...rest] = id.split(":");
  const value = rest.join(":");
  if (kind === "page") {
    actions.push(value);
  } else if (kind === "action" && value === "new-entity") {
    actions.openNewEntity();
  } else if (kind === "action" && value === "new-relationship") {
    actions.openNewRelationship();
  } else if (kind === "entity") {
    actions.push(`/explore?select=${encodeURIComponent(value)}`);
  } else if (kind === "wiki") {
    actions.push(`/wiki?page=${encodeURIComponent(value)}`);
  }
}

/** ⌘K / Ctrl+K opens the palette from anywhere — the only global shortcut this
 *  shell owns, so it does not need to special-case inputs/contenteditable: it
 *  does not collide with a browser or AT shortcut, and typing "k" alone is
 *  untouched. A hook, not an inline effect, so its branching is off
 *  WorkspaceChrome's own complexity count. */
/** Authoritative session check bounces an expired/revoked/forged cookie to sign-in. */
function useRedirectIfSignedOut(sessionPending: boolean, session: unknown): void {
  const router = useRouter();
  const signedOut = !sessionPending && session === null;
  useEffect(() => {
    if (signedOut) router.replace("/sign-in");
  }, [signedOut, router]);
}

function usePaletteShortcut(onOpen: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onOpen]);
}

/** The notification flyout's row → its destination route, `undefined` for an
 *  unknown/unbuilt one (a no-op click, same as `navigateToItem`'s rail rows). */
function notificationRoute(
  items: readonly Notification[],
  id: string,
): string | undefined {
  const target = items.find((n) => n.id === id);
  if (target === undefined) return undefined;
  const route = ITEM_ROUTES[target.link.sub] as string | undefined;
  if (route === undefined) return undefined;
  return target.link.tab === undefined ? route : `${route}?tab=${target.link.tab}`;
}

/** `push(route)`, only when `route` resolved to something — the shared shape
 *  of "navigate to this sidebar/rail/notification row, or no-op if it isn't
 *  wired to a route yet" (ponytail: unbuilt screens like ce-strategy). */
function pushIfDefined(push: (href: string) => void, route: string | undefined): void {
  if (route !== undefined) push(route);
}

/** Breadcrumb crumbs for the current route: Notifications is a special case
 *  outside the rail/sidebar nav config, everything else is section + item. */
function breadcrumbFor(
  pathname: string,
  section: { sidebar: SidebarConfig },
  activeItemId: string | undefined,
): readonly string[] {
  if (pathname.startsWith("/notifications")) return ["Notifications"];
  const crumb =
    activeItemId === undefined
      ? undefined
      : sidebarItemLabel(section.sidebar, activeItemId);
  return crumb === undefined ? [section.sidebar.title] : [section.sidebar.title, crumb];
}

/** Hoisted so the `?.` doesn't add a branch to WorkspaceChrome's own
 *  cyclomatic complexity — it's a plain accessor, not chrome-level logic. */
function workspaceNameOf(query: {
  data?: { data: { name: string } };
}): string | undefined {
  return query.data?.data.name;
}

/** Topbar's Explore-only counts/New-entity controls — only once the route is
 *  Explore and its live stats have arrived (see ExploreStatsBridge.tsx). */
function buildExploreControls(
  onExplore: boolean,
  stats: ExploreStats | undefined,
  onNewEntity: () => void,
  onNewRelationship: () => void,
): TopbarExploreControls | undefined {
  if (!onExplore || stats === undefined) return undefined;
  return {
    counts: {
      entities: stats.entities,
      relations: stats.relations,
      violations: stats.violations,
    },
    onNewEntity,
    onNewRelationship,
  };
}

function WorkspaceChrome({ children }: Readonly<{ children: ReactNode }>) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [exploreStats, setExploreStats] = useState<ExploreStats | undefined>(undefined);
  const onExplore = pathname === "/explore";

  usePaletteShortcut(() => {
    setPaletteOpen(true);
  });

  // Palette's dynamic groups (Entities, Wiki) — fetched only once the palette is
  // open. Both endpoints are already the app's real data source for these lists
  // (explore/page.tsx, wiki/page.tsx); TanStack Query dedupes against those
  // queries' cache when the palette opens while already on those screens.
  const paletteGraphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
    enabled: paletteOpen,
  });
  const paletteWikiQuery = useQuery({
    queryKey: ["wiki"],
    queryFn: () => api<WikiListResponse>("/api/v1/wiki"),
    enabled: paletteOpen,
  });

  /*
   * The AUTHORITATIVE session check. src/proxy.ts only sees whether a session
   * cookie exists — this asks the server, so an expired, revoked or forged cookie
   * still lands here as `null` and bounces. It also supplies the identity the
   * topbar shows, which used to come from whichever /api/v1/members row was
   * flagged `you` — a fixture, not a signed-in user.
   */
  const { data: session, isPending: sessionPending } = authClient.useSession();
  useRedirectIfSignedOut(sessionPending, session);

  const notifQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api<NotificationsResponse>("/api/v1/notifications"),
  });
  // Fetched once here (not per-page): every route that used to hardcode
  // "Bellbird Coffee" reads it back via useWorkspaceName(). Same query key as
  // Settings → General's own fetch, so TanStack Query dedupes rather than
  // firing a second request when that page is open.
  const workspaceQuery = useQuery({
    queryKey: ["settings", "workspace"],
    queryFn: () => api<Workspace>("/api/v1/settings/workspace"),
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
  const breadcrumb = breadcrumbFor(pathname, section, activeItemId);

  // ponytail: unbuilt screens (ce-strategy) are a no-op until their routes land.
  const navigateToItem = (id: string) => {
    pushIfDefined(router.push.bind(router), ITEM_ROUTES[id]);
  };

  // A fresh token per click, not a fixed `?newEntity=1`, so a second click while
  // already on Explore still changes the query string and re-fires the effect
  // that opens the drawer (see ExploreTemplate's `openNewEntityToken`).
  // `useCallback`, not a plain const: these are handed to buildExploreControls
  // and resolvePaletteSelection during render, and react-hooks/purity's
  // static analysis only recognises callback-hook output as event-handler-safe.
  const openNewEntity = useCallback(() => {
    router.push(`/explore?newEntity=${crypto.randomUUID()}`);
  }, [router]);
  const openNewRelationship = useCallback(() => {
    router.push(`/explore?newRelationship=${crypto.randomUUID()}`);
  }, [router]);

  const onPaletteSelect = (id: string) => {
    resolvePaletteSelection(id, {
      push: (href) => {
        router.push(href);
      },
      openNewEntity,
      openNewRelationship,
    });
  };

  const exploreControls: TopbarExploreControls | undefined = buildExploreControls(
    onExplore,
    exploreStats,
    openNewEntity,
    openNewRelationship,
  );

  return (
    <>
      <CommandPaletteHost
        open={paletteOpen}
        nodes={paletteGraphQuery.data?.data.nodes ?? []}
        kinds={paletteGraphQuery.data?.data.kinds ?? {}}
        wikiPages={paletteWikiQuery.data?.data.pages ?? []}
        onSelect={onPaletteSelect}
        onClose={() => {
          setPaletteOpen(false);
        }}
      />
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
          pushIfDefined(router.push.bind(router), SECTION_ROUTES[id]);
        }}
        onSelectItem={navigateToItem}
        onPaletteOpen={() => {
          setPaletteOpen(true);
        }}
        explore={exploreControls}
        onNotificationNavigate={(id) => {
          markRead.mutate(id);
          pushIfDefined(router.push.bind(router), notificationRoute(items, id));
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
        <WorkspaceNameProvider value={workspaceNameOf(workspaceQuery)}>
          <ExploreStatsProvider value={setExploreStats}>{children}</ExploreStatsProvider>
        </WorkspaceNameProvider>
      </WorkspaceShell>
    </>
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
