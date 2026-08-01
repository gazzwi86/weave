"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { Pill } from "@ui/atoms/Pill";
import { Select } from "@ui/atoms/select/Select";
import { StatusDot } from "@ui/atoms/StatusDot";
import { TextInput } from "@ui/atoms/TextInput";
import { Toggle } from "@ui/atoms/Toggle";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { TestKeyResponse } from "@/lib/schemas/ask";

import type { Gates } from "../permissions";
import { ProviderDrawer, type ProviderChoice } from "./ProviderDrawer";

/**
 * SettingsModelsTemplate — the mock's `#sub-set-models`: configured providers
 * (added one at a time via the ProviderDrawer, deleted per-row via the shared
 * ConfirmModal — both REAL, POST/DELETE-shaped through the container's
 * `onAddProvider`/`onTestProvider`/`onRemoveProvider`, which call
 * POST /api/v1/models-config/key and /test), plus model-tier pickers (REAL —
 * options are the models of connected providers, saved via
 * POST /api/v1/models-config/tiers through `onSaveTiers`). The budget card is
 * the last save-per-card dirty-state DEMO left here (no backing route yet,
 * .TASKS.md "Budget enforcement").
 */
export interface ProviderRow {
  name: string;
  status: "connected" | "invalid-key" | "available";
  latencyMs?: number;
  host?: string;
  baseUrl?: string;
}

export interface TierConfig {
  /** Null while no connected provider offers a model. */
  selected: string | null;
  /** The union of connected providers' model catalogues. */
  options: readonly string[];
  hint: string;
}

export interface BudgetConfig {
  monthlyCapUsd: number;
  spendUsd: number;
  alertAtPct: number;
  hardStop: boolean;
  resetsOn: string;
}

export interface SettingsModelsTemplateProps {
  /** The full provider catalogue — configured rows are those not "available". */
  providers: readonly ProviderRow[];
  tiers: { high: TierConfig; fast: TierConfig };
  budget: BudgetConfig;
  /** Owner-only gate (settings:manage, capability "models"). `{}` = may act. */
  gates?: Gates;
  /** POST /api/v1/models-config/key — the only key-storage path. An empty
   * apiKey means a keyless connect (base-URL providers). */
  onAddProvider: (
    provider: string,
    apiKey: string,
    baseUrl?: string,
  ) => Promise<{ ok: true; modelCount?: number } | { ok: false; detail: string }>;
  /** POST /api/v1/models-config/test — never persists. */
  onTestProvider: (
    provider: string,
    apiKey: string,
    baseUrl?: string,
  ) => Promise<TestKeyResponse>;
  /** POST /api/v1/models-config/tiers — persists the tier pickers. */
  onSaveTiers: (next: {
    high: string;
    fast: string;
  }) => Promise<{ ok: true } | { ok: false; detail: string }>;
  /** POST /api/v1/models-config/key with `apiKey: null` — disconnects. */
  onRemoveProvider: (
    provider: string,
  ) => Promise<{ ok: true } | { ok: false; detail: string }>;
}

const displayHost = (p: ProviderRow): string => {
  if (p.host !== undefined) return p.host;
  // Strip scheme + path without regex (sonarjs flags backtracking regexes).
  const afterScheme = p.baseUrl?.split("//").pop() ?? "";
  return afterScheme.split("/")[0];
};

function ProviderLine({
  provider,
  isDefault,
  reason,
  noteId,
  onFix,
  onDelete,
}: Readonly<{
  provider: ProviderRow;
  isDefault: boolean;
  /** Owner-gated (settings:manage) — fix/remove are administration, not reads.
   * Undefined = the caller's role may act. */
  reason?: string;
  noteId: string;
  onFix: () => void;
  onDelete: () => void;
}>) {
  const ok = provider.status === "connected";
  const locked = reason !== undefined;
  return (
    <div className="flex items-center gap-2.5 border-b border-border-soft py-2 last:border-b-0">
      <StatusDot color={ok ? "var(--color-success)" : "var(--color-danger)"} size={8} />
      <b className="font-semibold">{provider.name}</b>
      {isDefault && (
        <Pill title="Serves runs unless a model tier pins another provider">default</Pill>
      )}
      <span className="truncate font-mono text-xs text-text-subtle">
        {displayHost(provider)}
      </span>
      <span
        className={`ml-auto flex-none text-sm ${ok ? "text-success" : "text-danger"}`}
      >
        {ok ? (
          <>
            Connected
            {provider.latencyMs !== undefined && ` · ${String(provider.latencyMs)}ms`}
          </>
        ) : (
          <>
            Invalid key ·{" "}
            <button
              type="button"
              className="cursor-pointer font-semibold underline"
              {...gated(reason, noteId)}
              onClick={locked ? undefined : onFix}
            >
              fix
            </button>
          </>
        )}
      </span>
      <IconButton
        size="sm"
        aria-label={`Remove ${provider.name}`}
        {...gated(reason, noteId)}
        onClick={onDelete}
      >
        <Icon name="x" size={13} />
      </IconButton>
    </div>
  );
}

const TIERS_NOTE = "gate-tiers-card";

function TiersCard({
  tiers,
  reason,
  onSaveTiers,
}: Readonly<
  Pick<SettingsModelsTemplateProps, "tiers" | "onSaveTiers"> & { reason?: string }
>) {
  const { toast } = useToast();
  // `selected` comes from the DB and can name a model that's since dropped
  // out of `options` (its provider got disconnected) — seed "" so the
  // placeholder renders instead of a <select> pointed at a nonexistent
  // <option>, which Safari silently repaints as the first real one.
  const seed = (tier: TierConfig) =>
    tier.selected !== null && tier.options.includes(tier.selected) ? tier.selected : "";
  const [high, setHigh] = useState(seed(tiers.high));
  const [fast, setFast] = useState(seed(tiers.fast));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const result = await onSaveTiers({ high, fast });
    setSaving(false);
    if (result.ok) {
      setDirty(false);
      toast("success", "Model tiers saved — new runs pick these up immediately.");
    } else {
      toast("error", result.detail);
    }
  };

  const pickers: [string, string, TierConfig, (v: string) => void][] = [
    ["High-reasoning", high, tiers.high, setHigh],
    ["Fast", fast, tiers.fast, setFast],
  ];
  return (
    <SideCard title="Model tiers" icon="sparkles">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {pickers.map(([label, value, tier, set]) => (
          <Select
            key={label}
            label={label}
            value={value}
            helperText={tier.hint}
            onChange={(e) => {
              set(e.target.value);
              setDirty(true);
            }}
          >
            {value === "" && <option value="">Connect a provider…</option>}
            {tier.options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </Select>
        ))}
      </div>
      <p className="mt-2.5 text-xs text-text-subtle">
        Choices are the models your connected providers offer — an unknown model halts the
        run rather than silently swapping.
      </p>
      <PermissionNote id={TIERS_NOTE} reason={reason} className="mt-2" />
      <div className="mt-3.5 flex justify-end">
        <Button
          variant="gradient"
          size="md"
          // Never `disabled` while gated: the role reason must stay focusable
          // (aria-disabled), or the keyboard loses the explanation with it.
          disabled={
            reason === undefined && (!dirty || saving || high === "" || fast === "")
          }
          {...gated(reason, TIERS_NOTE)}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </SideCard>
  );
}

function BudgetCard({ budget }: Readonly<Pick<SettingsModelsTemplateProps, "budget">>) {
  const { toast } = useToast();
  const [cap, setCap] = useState(String(budget.monthlyCapUsd));
  const [alertAt, setAlertAt] = useState(`${String(budget.alertAtPct)}% of cap`);
  const [hardStop, setHardStop] = useState(budget.hardStop);
  const [dirty, setDirty] = useState(false);
  const [capError, setCapError] = useState<string>();

  const capNumber = Number.parseFloat(cap);
  const validCap = /^\d+(\.\d+)?$/.test(cap.trim()) && capNumber > 0;
  const pct = validCap
    ? Math.min(100, Math.round((budget.spendUsd / capNumber) * 100))
    : 0;

  const save = () => {
    if (!validCap) {
      setCapError("Enter the cap as a number of dollars.");
      return;
    }
    setDirty(false);
    toast("success", `Budget saved — $${String(capNumber)}/mo cap, alert at ${alertAt}.`);
  };

  return (
    <SideCard title="Budget" icon="gauge">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextInput
          label="Monthly cap (USD)"
          value={cap}
          error={capError}
          onChange={(e) => {
            setCap(e.target.value);
            setCapError(undefined);
            setDirty(true);
          }}
        />
        <Select
          label="Alert at"
          value={alertAt}
          onChange={(e) => {
            setAlertAt(e.target.value);
            setDirty(true);
          }}
        >
          <option>80% of cap</option>
          <option>50% of cap</option>
          <option>90% of cap</option>
        </Select>
      </div>
      <div className="mt-2 flex items-center justify-between gap-4 border-b border-border-soft py-2.5">
        <div>
          <span className="text-text">Hard stop</span>
          <span className="block text-xs text-text-subtle">
            Pause AI actions at 100% — nothing runs until the cap resets or is raised.
          </span>
        </div>
        <Toggle
          aria-label="Hard stop"
          checked={hardStop}
          onChange={(next) => {
            // Toggles stay save-on-click (mock pattern) — no dirty state.
            setHardStop(next);
            toast(
              "success",
              next
                ? "Hard stop enabled — AI actions pause at 100% of the cap."
                : "Hard stop disabled — spend can run past the cap until you re-enable it.",
            );
          }}
        />
      </div>
      <div className="mt-2.5 flex items-center gap-2.5 text-sm text-text-muted">
        <span className="flex-none">This month</span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-[3px] bg-overlay">
          <span
            className="block h-full rounded-[3px] bg-accent-gradient"
            style={{ width: `${String(pct)}%` }}
          />
        </span>
        <span className="flex-none font-mono text-xs">
          ${String(budget.spendUsd)} of ${validCap ? String(capNumber) : "—"} (
          {String(pct)}%) · resets {budget.resetsOn}
        </span>
      </div>
      <div className="mt-3.5 flex justify-end">
        <Button variant="gradient" size="md" disabled={!dirty} onClick={save}>
          Save
        </Button>
      </div>
    </SideCard>
  );
}

const PROVIDERS_NOTE = "gate-providers-card";

export function SettingsModelsTemplate({
  providers,
  tiers,
  budget,
  gates = {},
  onAddProvider,
  onTestProvider,
  onRemoveProvider,
  onSaveTiers,
}: Readonly<SettingsModelsTemplateProps>) {
  const { toast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [preset, setPreset] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<ProviderRow>();

  // The server is the only source of truth now — no local override of what is
  // "configured": a reload, another tab, or another Owner's change all show up
  // through the same `providers` prop the container refetches after a write.
  const configured = providers.filter((p) => p.status !== "available");
  const choices: readonly ProviderChoice[] = providers.map((p) => ({
    name: p.name,
    host: p.host,
    baseUrl: p.baseUrl,
  }));
  const defaultName = configured.find((p) => p.status === "connected")?.name;
  const rowReason = gates.models;

  const removeProvider = (row: ProviderRow) => {
    onRemoveProvider(row.name)
      .then((result) => {
        toast(
          result.ok ? "success" : "error",
          result.ok ? `${row.name} removed — its key was discarded.` : result.detail,
        );
      })
      .catch(() => {
        toast("error", `Could not remove ${row.name}.`);
      });
  };

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[720px]">
        <PageHeader
          eyebrow="Settings"
          title="Models & AI"
          sub="Which models Weave uses, where they run, and what they may spend. Admin only."
        />
        <SideCard
          title="Configured providers"
          icon="zap"
          actions={
            <Button
              {...gated(rowReason, PROVIDERS_NOTE)}
              onClick={() => {
                setPreset(undefined);
                setDrawerOpen(true);
              }}
            >
              Add provider
            </Button>
          }
        >
          <p className="mb-1 text-sm leading-[1.55] text-text-subtle">
            Each provider is added one at a time with its own key. The workspace default
            serves runs unless a model tier below pins another.
          </p>
          <PermissionNote id={PROVIDERS_NOTE} reason={rowReason} className="mb-2" />
          {configured.length === 0 ? (
            <p className="mt-2 text-md text-text-subtle">
              No providers yet — add one to enable AI features.
            </p>
          ) : (
            configured.map((p) => (
              <ProviderLine
                key={p.name}
                provider={p}
                isDefault={p.name === defaultName}
                reason={rowReason}
                noteId={PROVIDERS_NOTE}
                onFix={() => {
                  setPreset(p.name);
                  setDrawerOpen(true);
                  toast("info", `Paste a fresh ${p.name} key, then test the connection.`);
                }}
                onDelete={() => {
                  setDeleteTarget(p);
                }}
              />
            ))
          )}
        </SideCard>

        <TiersCard tiers={tiers} reason={rowReason} onSaveTiers={onSaveTiers} />
        <BudgetCard budget={budget} />
      </div>

      <ProviderDrawer
        open={drawerOpen}
        choices={choices}
        preset={preset}
        gates={gates}
        onAdd={onAddProvider}
        onTest={onTestProvider}
        onClose={() => {
          setDrawerOpen(false);
        }}
      />

      <ConfirmModal
        open={deleteTarget !== undefined}
        title={`Remove ${deleteTarget?.name ?? "provider"}?`}
        body={`Runs routed to ${deleteTarget?.name ?? "it"} stop immediately; model tiers pointing at its models fall back to the workspace default. The key is discarded.`}
        confirmLabel="Remove"
        onConfirm={() => {
          if (deleteTarget !== undefined) removeProvider(deleteTarget);
        }}
        onClose={() => {
          setDeleteTarget(undefined);
        }}
      />
    </main>
  );
}
