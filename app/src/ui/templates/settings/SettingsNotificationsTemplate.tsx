"use client";

import { useState } from "react";

import type { IconName } from "@ui/atoms/Icon";
import { Toggle } from "@ui/atoms/Toggle";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

/**
 * SettingsNotificationsTemplate — the mock's `#sub-set-notifications`:
 * notification preference toggles, grouped Model / Governance / Automations.
 * Toggles save on click (success toast, or optimistic flip + revert with an
 * error toast — the mock's standing failure demo on "Version published", left
 * untouched: it never calls `onToggle`, so it can't reach the real store).
 *
 * `prefs` holds only the OVERRIDES a member has saved (GET
 * /api/v1/settings/notification-preferences — migrations/0015, sparse by
 * design); absence means `row.defaultOn` applies, same fallback this template
 * already used with local-only state. `onToggle` PATCHes the override via the
 * container in `src/app/(workspace)/settings/notifications/page.tsx`.
 */
interface PrefRow {
  id: string;
  name: string;
  description: string;
  defaultOn: boolean;
  /** Standing save-failure demo: optimistic flip, then revert + error toast. */
  failDemo?: boolean;
  onMessage?: string;
  offMessage?: string;
}

interface PrefGroup {
  label: string;
  icon: IconName;
  rows: readonly PrefRow[];
}

/* Mirrors the mock's three cards, incl. its custom on/off toast copy. */
const GROUPS: readonly PrefGroup[] = [
  {
    label: "Model",
    icon: "graph",
    rows: [
      {
        id: "version-published",
        name: "Version published",
        description: "Someone publishes the model — batched per session.",
        defaultOn: true,
        failDemo: true, // the mock's standing revert-error demo — do not "fix"
      },
      {
        id: "rule-violations",
        name: "Rule violations",
        description: "New SHACL violations on entities you own.",
        defaultOn: true,
        onMessage:
          "Rule violation alerts on — new SHACL violations on your entities land in the bell.",
        offMessage: "Rule violation alerts off.",
      },
    ],
  },
  {
    label: "Governance",
    icon: "shield",
    rows: [
      {
        id: "proposal-reviews",
        name: "Proposal reviews",
        description: "A change proposal is waiting on your review.",
        defaultOn: true,
      },
      {
        id: "import-results",
        name: "Import results",
        description: "An import run has staged mutations to approve.",
        defaultOn: true,
      },
      {
        id: "budget-alerts",
        name: "Budget alerts",
        description: "The workspace crosses its AI spend threshold.",
        defaultOn: false,
        onMessage:
          "Budget alerts on — you’ll hear when spend crosses the alert threshold.",
        offMessage: "Budget alerts off — the hard stop still applies at 100%.",
      },
    ],
  },
  {
    label: "Automations",
    icon: "zap",
    rows: [
      {
        id: "automation-failures",
        name: "Automation failures",
        description: "A running automation errors or degrades.",
        defaultOn: true,
      },
    ],
  },
];

const REVERT_DELAY_MS = 600;

export interface SettingsNotificationsTemplateProps {
  /** Saved overrides only — a missing id means `row.defaultOn` applies. */
  prefs?: Partial<Record<string, boolean>>;
  /** Persists a real (non-demo) toggle; not called for the failDemo row. */
  onToggle?: (id: string, enabled: boolean) => void;
}

export function SettingsNotificationsTemplate({
  prefs = {},
  onToggle,
}: Readonly<SettingsNotificationsTemplateProps>) {
  const { toast } = useToast();
  // Local state seeds from `prefs` and layers the failDemo's optimistic
  // flip/revert on top — the demo never reaches `prefs`/`onToggle`.
  const [on, setOn] = useState<Partial<Record<string, boolean>>>(prefs);

  const flip = (row: PrefRow) => {
    const next = !(on[row.id] ?? prefs[row.id] ?? row.defaultOn);
    setOn((s) => ({ ...s, [row.id]: next }));
    if (row.failDemo === true) {
      // Failure path demo: optimistic flip, then revert + error toast.
      setTimeout(() => {
        setOn((s) => ({ ...s, [row.id]: !next }));
        toast("error", `Couldn’t save “${row.name} notifications” — try again.`);
      }, REVERT_DELAY_MS);
      return;
    }
    onToggle?.(row.id, next);
    const custom = next ? row.onMessage : row.offMessage;
    toast("success", custom ?? `${row.name} ${next ? "enabled" : "disabled"}.`);
  };

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[720px]">
        <PageHeader
          eyebrow="Settings"
          title="Notifications"
          sub="What lands in your bell. Email digests arrive in a later release."
        />
        {GROUPS.map((group) => (
          <SideCard key={group.label} title={group.label} icon={group.icon}>
            {group.rows.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-4 border-b border-border-soft py-2.5 last:border-b-0"
              >
                <div>
                  <span className="text-text">{row.name}</span>
                  <span className="block text-xs text-text-subtle">
                    {row.description}
                  </span>
                </div>
                <Toggle
                  aria-label={row.name}
                  checked={on[row.id] ?? prefs[row.id] ?? row.defaultOn}
                  onChange={() => {
                    flip(row);
                  }}
                />
              </div>
            ))}
          </SideCard>
        ))}
      </div>
    </main>
  );
}
