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
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { TestKeyResponse } from "@/lib/schemas/ask";

import type { Gates } from "../permissions";
import { AgentPermissionsCard } from "./AgentPermissionsCard";
import { ProviderDrawer, type ProviderChoice } from "./ProviderDrawer";

/**
 * SettingsModelsTemplate — the mock's `#sub-set-models`: configured providers
 * (added one at a time via the ProviderDrawer, deleted per-row via the shared
 * ConfirmModal — both REAL, POST/DELETE-shaped through the container's
 * `onAddProvider`/`onTestProvider`/`onRemoveProvider`, which call
 * POST /api/v1/models-config/key and /test), plus model-tier pickers (REAL —
 * options are the models of connected providers, saved via
 * POST /api/v1/models-config/tiers through `onSaveTiers`). The model-price
 * table is real too — POST /api/v1/models-config/prices, through
 * `onSavePrices`. Nothing here is demo state.
 *
 * There used to be a budget card here too (cap, alert %, hard stop). Removed
 * 0029: `provider_model` ships with every price NULL, so spend was always
 * $0.00 against any cap — a form that saved a policy nothing could ever
 * trip.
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
  /** Options measured below the recommended ~35B-parameter model floor
   * (0033) — undefined/missing is treated as "none measured", never a guess. */
  belowFloorOptions?: readonly string[];
  hint: string;
}

/** Price per MILLION tokens. Null is unpriced, and unpriced is free. */
export interface ModelPrice {
  provider: string;
  model: string;
  inputUsdPerMTok: number | null;
  outputUsdPerMTok: number | null;
}

export interface SettingsModelsTemplateProps {
  /** The full provider catalogue — configured rows are those not "available". */
  providers: readonly ProviderRow[];
  tiers: { high: TierConfig; fast: TierConfig };
  /** Connected providers' models, with whatever the Owner has priced them at. */
  prices: readonly ModelPrice[];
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
  /** POST /api/v1/models-config/prices — blank means unpriced means free. */
  onSavePrices: (
    prices: readonly ModelPrice[],
  ) => Promise<{ ok: true } | { ok: false; detail: string }>;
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

/**
 * Soft, non-blocking copy for a tier's Select when the picked model is one
 * `belowFloorOptions` measured under the recommended floor (catalog.ts,
 * FLOOR_PARAMS_B). Named local options so this doesn't read as "buy an API
 * key" — capable local models on capable hardware clear the floor too; the
 * evidence that prompted this was this deployment's hardware, not local
 * inference generally.
 */
const FLOOR_NOTE =
  "Likely below Weave's recommended ~35B-parameter floor — smaller models " +
  "tend to silently skip tool calls instead of erroring, which quietly " +
  "breaks grounding. A larger local model (e.g. Llama 3.3 70B, Qwen2.5 " +
  "32B+) or a larger hosted model clears it.";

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
        {pickers.map(([label, value, tier, set]) => {
          const belowFloor = tier.belowFloorOptions?.includes(value) ?? false;
          return (
            <Select
              key={label}
              label={label}
              value={value}
              helperText={belowFloor ? FLOOR_NOTE : tier.hint}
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
          );
        })}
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

const PRICES_NOTE = "gate-prices-card";

/** "" ⇄ null: a blank price box IS the unpriced (free) state, not a zero. */
const priceText = (n: number | null): string => (n === null ? "" : String(n));

function PricesCard({
  prices,
  reason,
  onSavePrices,
}: Readonly<
  Pick<SettingsModelsTemplateProps, "prices" | "onSavePrices"> & { reason?: string }
>) {
  const { toast } = useToast();
  // The separator is written as an escape, never as a literal NUL byte. A raw
  // NUL makes the whole file read as binary: grep skips it silently, which cost
  // an audit real time before anyone noticed the file was invisible to search.
  const key = (p: { provider: string; model: string }) => `${p.provider}\u0000${p.model}`;
  const [draft, setDraft] = useState<Record<string, [string, string]>>(() =>
    Object.fromEntries(
      prices.map((p) => [
        key(p),
        [priceText(p.inputUsdPerMTok), priceText(p.outputUsdPerMTok)],
      ]),
    ),
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const parse = (v: string): number | null | undefined => {
    if (v.trim() === "") return null;
    return /^\d+(\.\d+)?$/.test(v.trim()) ? Number.parseFloat(v) : undefined;
  };
  const values = prices.map((p) => draft[key(p)] ?? ["", ""]);
  const allValid = values.every(
    ([i, o]) => parse(i) !== undefined && parse(o) !== undefined,
  );

  const save = async () => {
    setSaving(true);
    const result = await onSavePrices(
      prices.map((p) => {
        const [i, o] = draft[key(p)] ?? ["", ""];
        return {
          provider: p.provider,
          model: p.model,
          inputUsdPerMTok: parse(i) ?? null,
          outputUsdPerMTok: parse(o) ?? null,
        };
      }),
    );
    setSaving(false);
    if (result.ok) {
      setDirty(false);
      toast("success", "Model prices saved — new calls cost these rates.");
    } else {
      toast("error", result.detail);
    }
  };

  const edit = (p: ModelPrice, index: 0 | 1, value: string) => {
    setDraft((d) => {
      const current = d[key(p)] ?? ["", ""];
      const next: [string, string] =
        index === 0 ? [value, current[1]] : [current[0], value];
      return { ...d, [key(p)]: next };
    });
    setDirty(true);
  };

  return (
    <SideCard title="Model prices" icon="gauge">
      <p className="mb-2 text-sm leading-[1.55] text-text-subtle">
        USD per million tokens, as your provider bills them. Weave ships no price list —
        published rates go stale, and a wrong number here is a wrong bill. Leave a box
        blank for a model that costs nothing to run, which is every local model.
      </p>
      <PermissionNote id={PRICES_NOTE} reason={reason} className="mb-2" />
      {prices.length === 0 ? (
        <p className="mt-2 text-md text-text-subtle">
          No models to price — connect a provider first.
        </p>
      ) : (
        prices.map((p) => {
          const [i, o] = draft[key(p)] ?? ["", ""];
          return (
            <div
              key={key(p)}
              className="flex items-center gap-2.5 border-b border-border-soft py-2 last:border-b-0"
            >
              <span className="min-w-0 flex-1">
                <b className="block truncate font-semibold">{p.model}</b>
                <span className="text-xs text-text-subtle">{p.provider}</span>
              </span>
              {/* readOnly, never `disabled`, for the reason stated on the tiers
                  Save above: a native disable drops the box out of the tab order
                  and takes the role explanation with it. */}
              <TextInput
                aria-label={`Input price per million tokens for ${p.model}`}
                value={i}
                placeholder="free"
                className="w-24"
                readOnly={reason !== undefined}
                {...gated(reason, PRICES_NOTE)}
                onChange={(e) => {
                  edit(p, 0, e.target.value);
                }}
              />
              <TextInput
                aria-label={`Output price per million tokens for ${p.model}`}
                value={o}
                placeholder="free"
                className="w-24"
                readOnly={reason !== undefined}
                {...gated(reason, PRICES_NOTE)}
                onChange={(e) => {
                  edit(p, 1, e.target.value);
                }}
              />
            </div>
          );
        })
      )}
      <div className="mt-3.5 flex justify-end">
        <Button
          variant="gradient"
          size="md"
          disabled={reason === undefined && (!dirty || saving || !allValid)}
          {...gated(reason, PRICES_NOTE)}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </SideCard>
  );
}

const PROVIDERS_NOTE = "gate-providers-card";

export function SettingsModelsTemplate({
  providers,
  tiers,
  prices,
  gates = {},
  onAddProvider,
  onTestProvider,
  onRemoveProvider,
  onSaveTiers,
  onSavePrices,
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
          sub="Which models Weave uses and where they run. Admin only."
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
        <PricesCard prices={prices} reason={rowReason} onSavePrices={onSavePrices} />
        <AgentPermissionsCard />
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
