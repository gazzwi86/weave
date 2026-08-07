"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { StatusDot } from "@ui/atoms/StatusDot";
import { TextInput } from "@ui/atoms/TextInput";
import { IntegrationCard } from "@ui/molecules/integration-card/IntegrationCard";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

/**
 * SettingsIntegrationsTemplate — the mock's `#sub-set-integrations`: the
 * IntegrationCard grid plus the connect drawer (name validation, host, key)
 * and the manage drawer (sync schedule, sync now, disconnect via the shared
 * ConfirmModal). Status changes are LOCAL DEMO STATE: the BFF integrations slice
 * is read-only and connector execution is backlog (.SPEC.md §10, "Managed
 * connectors … Real connector execution is backlog"), which is why the screen
 * exists while the actions do not.
 *
 * What that means for the copy, after the 2026-08-07 audit: nothing here may
 * claim work happened. "Sync now" used to toast "sync complete — no schema
 * changes", asserting a DIFF RESULT for a sync that never ran, and the status
 * line read Connected regardless of the row. Both said the product had done
 * something it cannot do, which is the canned tier P6 removed elsewhere.
 */
export interface IntegrationRow {
  name: string;
  category: string;
  monogram: string;
  color: string;
  status: "connected" | "error" | "available";
  lastSync?: string;
  host?: string;
  description: string;
}

export interface SettingsIntegrationsTemplateProps {
  /** Workspace display name — Better Auth's `organization.name`, fetched once by the shell. */
  workspaceName: string;
  integrations: readonly IntegrationRow[];
  /** `gates.workspace` — connecting a source is a `settings:manage` action. */
  gates?: Gates;
}

/** The dot beside a connection's status, so the drawer stops reading Connected
 *  for a row that is not. */
function statusColor(status: IntegrationRow["status"] | undefined): string {
  if (status === "connected") return "var(--color-success)";
  if (status === "error") return "var(--color-danger)";
  return "var(--color-text-subtle)";
}

const ZapTile = (
  <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
    <Icon name="zap" size={15} />
  </span>
);

function ConnectDrawer({
  workspaceName,
  target,
  onClose,
  onConnect,
  reason,
}: Readonly<{
  workspaceName: string;
  target?: IntegrationRow;
  onClose: () => void;
  onConnect: (name: string) => void;
  reason?: string;
}>) {
  const [name, setName] = useState<string>();
  const [nameError, setNameError] = useState<string>();
  const open = target !== undefined;
  const value = name ?? (target === undefined ? "" : `${workspaceName} — ${target.name}`);

  const close = () => {
    setName(undefined);
    setNameError(undefined);
    onClose();
  };

  const submit = () => {
    if (value.trim() === "") {
      setNameError("Give the connection a name.");
      return;
    }
    setName(undefined);
    onConnect(target?.name ?? "");
  };

  return (
    <Drawer
      open={open}
      title={`${target?.status === "error" ? "Reconnect" : "Connect"} ${target?.name ?? ""}`}
      icon={ZapTile}
      onClose={close}
      footer={
        <>
          <Button variant="line" size="md" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="gradient"
            size="md"
            {...gated(reason, "integrations-connect-note")}
            onClick={submit}
          >
            Connect
          </Button>
        </>
      }
    >
      <PermissionNote id="integrations-connect-note" reason={reason} className="mb-2" />
      <p className="mb-3.5 text-md leading-[1.55] text-text-muted">
        Weave reads metadata only — schemas, objects, sync timestamps.{" "}
        <b className="text-text">Read-only metadata sync</b>; it never writes to the
        source.
      </p>
      <TextInput
        label="Connection name *"
        value={value}
        error={nameError}
        onChange={(e) => {
          setName(e.target.value);
          setNameError(undefined);
        }}
      />
      <TextInput
        label="Host / account"
        className="mt-3"
        placeholder="e.g. bellbird.ap-southeast-2"
        defaultValue={target?.host ?? ""}
      />
      <TextInput
        label="API key / secret"
        className="mt-3"
        type="password"
        placeholder="••••••••••••"
      />
    </Drawer>
  );
}

function ManageDrawer({
  target,
  onClose,
  onSyncNow,
  onDisconnect,
  reason,
}: Readonly<{
  target?: IntegrationRow;
  onClose: () => void;
  onSyncNow: () => void;
  onDisconnect: () => void;
  reason?: string;
}>) {
  const { toast } = useToast();
  return (
    <Drawer
      open={target !== undefined}
      title={target?.name ?? "Manage connection"}
      icon={ZapTile}
      onClose={onClose}
      footer={
        <div className="flex flex-1 items-center justify-between">
          <Button
            className="text-danger"
            {...gated(reason, "integrations-manage-note")}
            onClick={onDisconnect}
          >
            Disconnect
          </Button>
          <Button
            variant="gradient"
            size="md"
            {...gated(reason, "integrations-manage-note")}
            onClick={onSyncNow}
          >
            Sync now
          </Button>
        </div>
      }
    >
      <PermissionNote id="integrations-manage-note" reason={reason} className="mb-2" />
      <div className="mb-3.5">
        <span className="text-sm font-semibold text-text-muted">Status</span>
        <div className="mt-1 flex items-center gap-1.5 text-md text-text-muted">
          <StatusDot color={statusColor(target?.status)} size={7} />
          {target?.status === "connected" ? "Connected" : "Not connected"} · last sync{" "}
          {target?.lastSync ?? "—"} · read-only metadata
        </div>
      </div>
      <Select
        label="Sync schedule"
        defaultValue="Every 15 minutes"
        helperText="Metadata only — a sync never blocks the source system."
        onChange={() => {
          toast("success", "Sync schedule updated.");
        }}
      >
        <option>Every 15 minutes</option>
        <option>Hourly</option>
        <option>Daily at 02:00</option>
        <option>Manual only</option>
      </Select>
      <div className="mt-3.5">
        <span className="text-sm font-semibold text-text-muted">Feeds</span>
        <p className="mt-1 text-md leading-[1.6] text-text-muted">
          Import proposals · Component entity health · dataset schemas for grounding.
        </p>
      </div>
    </Drawer>
  );
}

export function SettingsIntegrationsTemplate({
  workspaceName,
  integrations,
  gates = {},
}: Readonly<SettingsIntegrationsTemplateProps>) {
  const { toast } = useToast();
  const [rows, setRows] = useState<readonly IntegrationRow[]>(integrations);
  const [connectTarget, setConnectTarget] = useState<IntegrationRow>();
  const [manageTarget, setManageTarget] = useState<IntegrationRow>();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const patch = (name: string, changes: Partial<IntegrationRow>) => {
    setRows((rs) => rs.map((r) => (r.name === name ? { ...r, ...changes } : r)));
  };

  const connect = (name: string) => {
    patch(name, { status: "connected", lastSync: "just now" });
    setConnectTarget(undefined);
    toast("info", `${name} saved on this screen. No connector runs yet.`);
  };

  const syncNow = () => {
    const name = manageTarget?.name ?? "";
    // Never report a result: no sync runs, so there is nothing to report.
    toast("info", `Weave cannot scan ${name} yet — connector execution is backlog.`);
  };

  const disconnect = () => {
    const name = manageTarget?.name ?? "";
    patch(name, { status: "available", lastSync: undefined });
    setManageTarget(undefined);
    toast("info", `${name} removed from this screen.`);
  };

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[980px]">
        <PageHeader
          eyebrow="Settings"
          title="Integrations"
          sub="Connected systems ground the ontology — Import reads their metadata and keeps your Component entities and datasets in sync. Every connected system is also an import source: scan it from the Import page to stage model changes from what it holds."
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((g) => (
            <IntegrationCard
              key={g.name}
              name={g.name}
              category={g.category}
              monogram={g.monogram}
              color={g.color}
              description={g.description}
              status={g.status}
              lastSync={g.lastSync}
              onAction={() => {
                if (g.status === "connected") setManageTarget(g);
                else setConnectTarget(g);
              }}
            />
          ))}
        </div>
      </div>

      <ConnectDrawer
        reason={gates.workspace}
        workspaceName={workspaceName}
        target={connectTarget}
        onClose={() => {
          setConnectTarget(undefined);
        }}
        onConnect={connect}
      />
      <ManageDrawer
        reason={gates.workspace}
        target={rows.find((r) => r.name === manageTarget?.name)}
        onClose={() => {
          setManageTarget(undefined);
        }}
        onSyncNow={syncNow}
        onDisconnect={() => {
          setConfirmDisconnect(true);
        }}
      />
      <ConfirmModal
        open={confirmDisconnect}
        title={`Disconnect ${manageTarget?.name ?? "connection"}?`}
        body={`Import and grounding stop reading ${manageTarget?.name ?? "it"}. Entities already in the model stay, but their sync status goes stale.`}
        confirmLabel="Disconnect"
        onConfirm={disconnect}
        onClose={() => {
          setConfirmDisconnect(false);
        }}
      />
    </main>
  );
}
