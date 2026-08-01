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
 * Providers with a real, wired probe (src/lib/ai/catalog.ts): Anthropic and
 * OpenAI by name, plus every base-URL provider (Ollama, gateways — probed via
 * the OpenAI-compatible models endpoint, keyless if no key is given). Anything
 * else gets an honest `not-wired` note instead of a faked pass, matching the
 * server's own POST /api/v1/models-config/test.
 */
const PROBEABLE = new Set(["Anthropic", "OpenAI"]);

export interface ProviderDrawerProps {
  open: boolean;
  choices: readonly ProviderChoice[];
  /** Preselect a provider (the invalid-key row's "fix" link). */
  preset?: string;
  /** Owner-only gate (settings:manage capability "models"). `{}` = may act. */
  gates?: Gates;
  /** POST .../key — the only key-storage path. An empty apiKey means a keyless
   * connect (base-URL providers). Never throws: failures come back `ok: false`. */
  onAdd: (
    provider: string,
    apiKey: string,
    baseUrl?: string,
  ) => Promise<{ ok: true; modelCount?: number } | { ok: false; detail: string }>;
  /** POST .../test — never persists. Never throws: engine/network failures still
   * resolve to a `TestKeyResponse` so the drawer can render the true outcome. */
  onTest: (
    provider: string,
    apiKey: string,
    baseUrl?: string,
  ) => Promise<TestKeyResponse>;
  onClose: () => void;
}

const DRAWER_NOTE = "gate-provider-drawer";

/** Which provider the drawer is on: explicit pick, then preset, then the first choice. */
function activeName(
  selected: string | undefined,
  preset: string | undefined,
  choices: readonly ProviderChoice[],
): string {
  return selected ?? preset ?? choices.at(0)?.name ?? "";
}

/** The Add success toast — model count when the probe listed one, honesty otherwise. */
function addedToast(name: string, modelCount?: number): string {
  return modelCount !== undefined && modelCount > 0
    ? `${name} connected — ${String(modelCount)} models now appear in the tier pickers.`
    : `${name} connected — its models appear in the tier pickers once it answers a probe.`;
}

/** Why "Test connection" is blocked, if it is — module-level to keep the
 * component's cyclomatic complexity under the gate's ceiling. */
function testReasonFor(
  name: string,
  hasBaseUrl: boolean,
  roleReason?: string,
): string | undefined {
  if (roleReason !== undefined) return roleReason;
  if (PROBEABLE.has(name) || hasBaseUrl) return undefined;
  return `Weave cannot test ${name} live yet — Add provider still saves the key untested.`;
}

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

  const name = activeName(selected, preset, choices);
  const choice = choices.find((c) => c.name === name);
  const hasBaseUrl = choice?.baseUrl !== undefined;
  // Base-URL providers (Ollama, gateways) carry the credential in the endpoint
  // itself — the key is optional, and connecting lists that endpoint's models.
  const keyOptional = hasBaseUrl;
  const roleReason = gates.models;
  // The role reason wins: it blocks BOTH controls outright. Once the role
  // allows, "Test connection" still needs to say when there is no real probe
  // for this provider — that is an honesty note, not a permission gate.
  const testReason = testReasonFor(name, hasBaseUrl, roleReason);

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
    if (apiKey.trim() === "" && !keyOptional) {
      setKeyError("Paste an API key to test.");
      return;
    }
    setTesting(true);
    setTestResult(undefined);
    const result = await onTest(name, apiKey.trim(), baseUrl ?? choice?.baseUrl);
    setTesting(false);
    setTestResult(result);
    if (result.status === "rejected") setKeyError(result.detail);
    if (result.status === "connected") toast("success", `${name} connected.`);
  };

  const add = async () => {
    if (apiKey.trim() === "" && !keyOptional) {
      setKeyError("Paste an API key for this provider.");
      return;
    }
    setSaving(true);
    const result = await onAdd(name, apiKey.trim(), baseUrl ?? choice?.baseUrl);
    setSaving(false);
    if (!result.ok) {
      setKeyError(result.detail);
      return;
    }
    toast("success", addedToast(name, result.modelCount));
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
          label={keyOptional ? "API key (optional)" : "API key"}
          className="flex-1"
          type={showKey ? "text" : "password"}
          placeholder={
            keyOptional ? "Leave empty for a local or gateway endpoint" : "sk-…"
          }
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
