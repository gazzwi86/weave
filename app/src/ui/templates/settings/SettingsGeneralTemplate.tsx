"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { Gates } from "../permissions";

/**
 * SettingsGeneralTemplate — the mock's `#sub-set-general`: the Workspace card
 * with the wave6c save pattern — explicit Save per card, disabled until dirty,
 * inline validation blocks, success toast on save. Backed by the real
 * organization row (GET/PATCH /api/v1/settings/workspace) via the container in
 * `src/app/(workspace)/settings/page.tsx`.
 *
 * `gates.workspace` disables every field AND Save with a stated reason
 * (`aria-disabled`, never plain `disabled` — see PermissionNote) when the
 * caller's role lacks `settings:manage`. The server is the real boundary
 * (`PATCH /api/v1/settings/workspace`'s ROUTE_PERMISSIONS row); this only keeps
 * the UI honest about it.
 */
export interface WorkspaceSettings {
  name: string;
  description: string;
  region: string;
}

export interface SettingsGeneralTemplateProps {
  workspace: WorkspaceSettings;
  onSave: (next: WorkspaceSettings) => void;
  /** Reasons the signed-in role may not edit workspace identity; `{}` = it may. */
  gates?: Gates;
}

const WORKSPACE_NOTE = "gate-workspace-manage";

export function SettingsGeneralTemplate({
  workspace,
  onSave,
  gates = {},
}: Readonly<SettingsGeneralTemplateProps>) {
  const { toast } = useToast();
  const [values, setValues] = useState(workspace);
  const [dirty, setDirty] = useState(false);
  const [nameError, setNameError] = useState<string>();

  const fieldGate = gated(gates.workspace, WORKSPACE_NOTE);
  const locked = gates.workspace !== undefined;

  const save = () => {
    if (locked) return; // the gate, in fact and not only in label
    if (values.name.trim() === "") {
      setNameError("The workspace needs a name.");
      return;
    }
    setDirty(false);
    onSave({ ...values, name: values.name.trim() });
    toast(
      "success",
      `Workspace settings saved — this workspace is “${values.name.trim()}”.`,
    );
  };

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[640px]">
        <PageHeader
          eyebrow="Settings"
          title="General"
          sub="Workspace identity and defaults."
        />
        <SideCard title="Workspace">
          <TextInput
            label="Name"
            value={values.name}
            error={nameError}
            {...fieldGate}
            onChange={(e) => {
              if (locked) return; // gated, in fact — not just in label
              setValues((v) => ({ ...v, name: e.target.value }));
              setNameError(undefined);
              setDirty(true);
            }}
          />
          <TextArea
            label="Description"
            className="mt-3"
            value={values.description}
            {...fieldGate}
            onChange={(e) => {
              if (locked) return;
              setValues((v) => ({ ...v, description: e.target.value }));
              setDirty(true);
            }}
          />
          <Select
            label="Region"
            className="mt-3"
            value={values.region}
            {...fieldGate}
            helperText="Data residency — locked by the Data residency policy."
            onChange={(e) => {
              if (locked) return;
              setValues((v) => ({ ...v, region: e.target.value }));
              setDirty(true);
            }}
          >
            <option>Australia (ap-southeast-2)</option>
          </Select>
          <div className="mt-3.5 flex items-center justify-end gap-3">
            <PermissionNote id={WORKSPACE_NOTE} reason={gates.workspace} />
            <Button
              variant="gradient"
              size="md"
              disabled={!locked && !dirty}
              {...fieldGate}
              onClick={save}
            >
              Save
            </Button>
          </div>
        </SideCard>
      </div>
    </main>
  );
}
