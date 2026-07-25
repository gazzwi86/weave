"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

/**
 * ProviderDrawer — the mock's "Add provider" aside (Settings → Models & AI):
 * providers are added ONE at a time — provider select, base URL for gateways/
 * local, API key with Show + "Test connection". OpenAI is the standing
 * invalid-key error demo (see .think.md batch-3 item 6) — its test always
 * fails with a 401 until real config lands.
 */
export interface ProviderChoice {
  name: string;
  host?: string;
  baseUrl?: string;
}

export interface ProviderDrawerProps {
  open: boolean;
  choices: readonly ProviderChoice[];
  /** Preselect a provider (the invalid-key row's "fix" link). */
  preset?: string;
  onAdd: (provider: { name: string; host: string }) => void;
  onClose: () => void;
}

const TEST_DELAY_MS = 900;

const hostOf = (choice: ProviderChoice | undefined, baseUrl: string): string => {
  if (choice?.baseUrl !== undefined) {
    // Strip scheme + path without regex (sonarjs flags backtracking regexes).
    const afterScheme = baseUrl.split("//").pop() ?? "";
    const host = afterScheme.split("/")[0];
    return host === "" ? "custom endpoint" : host;
  }
  return choice?.host ?? "custom endpoint";
};

export function ProviderDrawer({
  open,
  choices,
  preset,
  onAdd,
  onClose,
}: Readonly<ProviderDrawerProps>) {
  const { toast } = useToast();
  const [selected, setSelected] = useState<string>();
  const [baseUrl, setBaseUrl] = useState<string>();
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [keyError, setKeyError] = useState<string>();
  const [testing, setTesting] = useState(false);
  const [connected, setConnected] = useState(false);

  const name = selected ?? preset ?? choices.at(0)?.name ?? "";
  const choice = choices.find((c) => c.name === name);

  const reset = () => {
    setSelected(undefined);
    setBaseUrl(undefined);
    setApiKey("");
    setShowKey(false);
    setKeyError(undefined);
    setConnected(false);
  };

  const close = () => {
    reset();
    onClose();
  };

  const testConnection = () => {
    setTesting(true);
    setTimeout(() => {
      setTesting(false);
      if (name === "OpenAI") {
        /* standing invalid-key demo — do not "fix" */
        setKeyError("This key was rejected by the provider — paste a current one.");
        toast("error", "OpenAI rejected the key (401) — paste a current one.");
        return;
      }
      setKeyError(undefined);
      setConnected(true);
      toast("success", `${name} connected.`);
    }, TEST_DELAY_MS);
  };

  const add = () => {
    if (apiKey.trim() === "") {
      setKeyError("Paste an API key for this provider.");
      return;
    }
    onAdd({ name, host: hostOf(choice, baseUrl ?? choice?.baseUrl ?? "") });
    reset();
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
          <Button variant="gradient" size="md" onClick={add}>
            Add provider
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
          setConnected(false);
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
        <Button size="md" className="mb-px" disabled={testing} onClick={testConnection}>
          {testing ? "Testing…" : "Test connection"}
        </Button>
      </div>
      {connected && (
        <p className="mt-2 text-[12px] font-semibold text-success">Connected · 128ms</p>
      )}
    </Drawer>
  );
}
