"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { Pill } from "@ui/atoms/Pill";
import { Select } from "@ui/atoms/select/Select";
import { StatusDot } from "@ui/atoms/StatusDot";
import { TextInput } from "@ui/atoms/TextInput";
import { Toggle } from "@ui/atoms/Toggle";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import { ProviderDrawer, type ProviderChoice } from "./ProviderDrawer";

/**
 * SettingsModelsTemplate — the mock's `#sub-set-models`: configured providers
 * (added one at a time via the ProviderDrawer, deleted per-row via the shared
 * ConfirmModal), model-tier pickers and the budget card — both with the
 * save-per-card dirty-state pattern. The OpenAI row is the standing
 * invalid-key error-state demo (see .think.md batch-3 item 6) — remove it
 * when real config lands.
 */
export interface ProviderRow {
  name: string;
  status: "connected" | "invalid-key" | "available";
  latencyMs?: number;
  host?: string;
  baseUrl?: string;
}

export interface TierConfig {
  selected: string;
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
  onFix,
  onDelete,
}: Readonly<{
  provider: ProviderRow;
  isDefault: boolean;
  onFix: () => void;
  onDelete: () => void;
}>) {
  const ok = provider.status === "connected";
  return (
    <div className="flex items-center gap-2.5 border-b border-border-soft py-2 last:border-b-0">
      <StatusDot color={ok ? "var(--color-success)" : "var(--color-danger)"} size={8} />
      <b className="font-semibold">{provider.name}</b>
      {isDefault && (
        <Pill title="Serves runs unless a model tier pins another provider">default</Pill>
      )}
      <span className="truncate font-mono text-[11.5px] text-text-subtle">
        {displayHost(provider)}
      </span>
      <span
        className={`ml-auto flex-none text-[12.5px] ${ok ? "text-success" : "text-danger"}`}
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
              onClick={onFix}
            >
              fix
            </button>
          </>
        )}
      </span>
      <IconButton size="sm" aria-label={`Remove ${provider.name}`} onClick={onDelete}>
        <Icon name="x" size={13} />
      </IconButton>
    </div>
  );
}

function TiersCard({ tiers }: Readonly<Pick<SettingsModelsTemplateProps, "tiers">>) {
  const { toast } = useToast();
  const [high, setHigh] = useState(tiers.high.selected);
  const [fast, setFast] = useState(tiers.fast.selected);
  const [dirty, setDirty] = useState(false);

  return (
    <SideCard title="Model tiers" icon="sparkles">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label="High-reasoning"
          value={high}
          helperText={tiers.high.hint}
          onChange={(e) => {
            setHigh(e.target.value);
            setDirty(true);
          }}
        >
          {tiers.high.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </Select>
        <Select
          label="Fast"
          value={fast}
          helperText={tiers.fast.hint}
          onChange={(e) => {
            setFast(e.target.value);
            setDirty(true);
          }}
        >
          {tiers.fast.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </Select>
      </div>
      <p className="mt-2.5 text-xs text-text-subtle">
        Choices come from the validated allow-list — an unknown model halts the run
        rather than silently swapping.
      </p>
      <div className="mt-3.5 flex justify-end">
        <Button
          variant="gradient"
          size="md"
          disabled={!dirty}
          onClick={() => {
            setDirty(false);
            toast("success", "Model tiers saved — new runs pick these up immediately.");
          }}
        >
          Save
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
    toast(
      "success",
      `Budget saved — $${String(capNumber)}/mo cap, alert at ${alertAt}.`,
    );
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

export function SettingsModelsTemplate({
  providers,
  tiers,
  budget,
}: Readonly<SettingsModelsTemplateProps>) {
  const { toast } = useToast();
  const [configured, setConfigured] = useState<readonly ProviderRow[]>(() =>
    providers.filter((p) => p.status !== "available"),
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [preset, setPreset] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<ProviderRow>();

  const choices: readonly ProviderChoice[] = providers.map((p) => ({
    name: p.name,
    host: p.host,
    baseUrl: p.baseUrl,
  }));
  const defaultName = configured.find((p) => p.status === "connected")?.name;

  const addProvider = ({ name, host }: { name: string; host: string }) => {
    const existing = configured.some((p) => p.name === name);
    setConfigured((rows) => {
      const next: ProviderRow = { name, host, status: "connected" };
      return existing
        ? rows.map((r) => (r.name === name ? next : r))
        : [...rows, next];
    });
    setDrawerOpen(false);
    toast(
      "success",
      existing
        ? `${name} key replaced — the connection is healthy again.`
        : `${name} added — its models now appear in the tier pickers.`,
    );
  };

  const removeProvider = (row: ProviderRow) => {
    setConfigured((rows) => rows.filter((r) => r.name !== row.name));
    toast("success", `${row.name} removed — its key was discarded.`);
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
              onClick={() => {
                setPreset(undefined);
                setDrawerOpen(true);
              }}
            >
              Add provider
            </Button>
          }
        >
          <p className="mb-1 text-[12.5px] leading-[1.55] text-text-subtle">
            Each provider is added one at a time with its own key. The workspace
            default serves runs unless a model tier below pins another.
          </p>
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

        <TiersCard tiers={tiers} />
        <BudgetCard budget={budget} />
      </div>

      <ProviderDrawer
        open={drawerOpen}
        choices={choices}
        preset={preset}
        onAdd={addProvider}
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
