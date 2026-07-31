"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { Select } from "@ui/atoms/select/Select";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { TestKeyResponse } from "@/lib/schemas/ask";

import type { Gates } from "../permissions";

/**
 * ProviderDrawer — the "Add provider" aside (Settings → Models & AI): provider
 * select, base URL for gateways/local, API key with Show + a REAL
 * `Test connection` (POST /api/v1/models-config/test) and a REAL `Add provider`
 * (POST /api/v1/models-config/key, the container's `onAdd`/`onTest`). Neither
 * call happens here directly — templates stay dumb, the container in
 * src/app/(workspace)/settings/models/page.tsx owns the fetch.
 */
export interface ProviderChoice {
  name: string;
  host?: string;
  baseUrl?: string;
}

/**
 * Providers with a real, wired probe (src/lib/ai/anthropic.ts `probeKey`) — only
 * Anthropic has an SDK client in this codebase. Every other catalogue entry gets
 * an honest `not-wired` note instead of a faked pass, matching the server's own
 * POST /api/v1/models-config/test.
 */
const PROBEABLE = new Set(["Anthropic"]);

export interface ProviderDrawerProps {
  open: boolean;
  choices: readonly ProviderChoice[];
  /** Preselect a provider (the invalid-key row's "fix" link). */
  preset?: string;
  /** Owner-only gate (settings:manage capability "models"). `{}` = may act. */
  gates?: Gates;
  /** POST .../key — the only key-storage path. Never throws: failures come back `ok: false`. */
  onAdd: (
    provider: string,
    apiKey: string,
  ) => Promise<{ ok: true } | { ok: false; detail: string }>;
  /** POST .../test — never persists. Never throws: engine/network failures still
   * resolve to a `TestKeyResponse` so the drawer can render the true outcome. */
  onTest: (provider: string, apiKey: string) => Promise<TestKeyResponse>;
  onClose: () => void;
}

const DRAWER_NOTE = "gate-provider-drawer";

/** The one-line outcome under the key field — pulled out of the component body
 * to keep its cyclomatic complexity under the gate's threshold. */
function TestResultNote({ result }: Readonly<{ result: TestKeyResponse | undefined }>) {
  if (result === undefined) return null;
  if (result.status === "connected")
    return <p className="mt-2 text-[12px] font-semibold text-success">{result.detail}</p>;
  if (result.status === "not-wired")
    return <p className="mt-2 text-[12px] text-text-subtle">{result.detail}</p>;
  if (result.status === "unreachable")
    return <p className="mt-2 text-[12px] font-semibold text-danger">{result.detail}</p>;
  return null;
}

export function ProviderDrawer({
  open,
  choices,
  preset,
  gates = {},
  onAdd,
  onTest,
  onClose,
}: Readonly<ProviderDrawerProps>) {
  const { toast } = useToast();
  const [selected, setSelected] = useState<string>();
  const [baseUrl, setBaseUrl] = useState<string>();
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [keyError, setKeyError] = useState<string>();
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<TestKeyResponse>();

  const name = selected ?? preset ?? choices.at(0)?.name ?? "";
  const choice = choices.find((c) => c.name === name);
  const roleReason = gates.models;
  // The role reason wins: it blocks BOTH controls outright. Once the role
  // allows, "Test connection" still needs to say when there is no real probe
  // for this provider — that is an honesty note, not a permission gate.
  const testReason =
    roleReason ??
    (PROBEABLE.has(name)
      ? undefined
      : `Weave cannot test ${name} live yet — Add provider still saves the key untested.`);

  const reset = () => {
    setSelected(undefined);
    setBaseUrl(undefined);
    setApiKey("");
    setShowKey(false);
    setKeyError(undefined);
    setTestResult(undefined);
  };

  const close = () => {
    reset();
    onClose();
  };

  const testConnection = async () => {
    if (apiKey.trim() === "") {
      setKeyError("Paste an API key to test.");
      return;
    }
    setTesting(true);
    setTestResult(undefined);
    const result = await onTest(name, apiKey);
    setTesting(false);
    setTestResult(result);
    if (result.status === "rejected") setKeyError(result.detail);
    if (result.status === "connected") toast("success", `${name} connected.`);
  };

  const add = async () => {
    if (apiKey.trim() === "") {
      setKeyError("Paste an API key for this provider.");
      return;
    }
    setSaving(true);
    const result = await onAdd(name, apiKey);
    setSaving(false);
    if (!result.ok) {
      setKeyError(result.detail);
      return;
    }
    toast("success", `${name} connected — its models now appear in the tier pickers.`);
    close();
  };

  return (
    <Drawer
      open={open}
      title="Add provider"
      icon={
        <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="zap" size={15} />
        </span>
      }
      onClose={close}
      footer={
        <>
          <Button variant="line" size="md" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="gradient"
            size="md"
            disabled={saving}
            {...gated(roleReason, DRAWER_NOTE)}
            onClick={() => void add()}
          >
            {saving ? "Adding…" : "Add provider"}
          </Button>
        </>
      }
    >
      <p className="mb-3.5 text-md leading-[1.55] text-text-muted">
        Paste the provider&rsquo;s API key and test the connection — once added, its
        models appear in the tier pickers.
      </p>
      <Select
        label="Provider"
        value={name}
        helperText="Gateways route to multiple upstream models behind one endpoint."
        onChange={(e) => {
          setSelected(e.target.value);
          setBaseUrl(undefined);
          setKeyError(undefined);
          setTestResult(undefined);
        }}
      >
        {choices.map((c) => (
          <option key={c.name}>{c.name}</option>
        ))}
      </Select>
      {choice?.baseUrl !== undefined && (
        <TextInput
          label="Base URL"
          className="mt-3"
          value={baseUrl ?? choice.baseUrl}
          helperText="Where Weave sends requests for this provider."
          onChange={(e) => {
            setBaseUrl(e.target.value);
          }}
        />
      )}
      <div className="mt-3 flex items-end gap-2">
        <TextInput
          label="API key"
          className="flex-1"
          type={showKey ? "text" : "password"}
          placeholder="sk-…"
          value={apiKey}
          error={keyError}
          onChange={(e) => {
            setApiKey(e.target.value);
            setKeyError(undefined);
            setTestResult(undefined);
          }}
        />
        <Button
          variant="line"
          size="md"
          className="mb-px"
          onClick={() => {
            setShowKey((s) => !s);
          }}
        >
          {showKey ? "Hide" : "Show"}
        </Button>
        <Button
          size="md"
          className="mb-px"
          disabled={testing}
          {...gated(testReason, DRAWER_NOTE)}
          onClick={() => void testConnection()}
        >
          {testing ? "Testing…" : "Test connection"}
        </Button>
      </div>
      <PermissionNote id={DRAWER_NOTE} reason={testReason} className="mt-2" />
      <TestResultNote result={testResult} />
    </Drawer>
  );
}
