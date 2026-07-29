"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

/**
 * SettingsGeneralTemplate — the mock's `#sub-set-general`: the Workspace card
 * with the wave6c save pattern — explicit Save per card, disabled until dirty,
 * inline validation blocks, success toast on save.
 */
export interface WorkspaceSettings {
  name: string;
  description: string;
  region: string;
}

export interface SettingsGeneralTemplateProps {
  workspace: WorkspaceSettings;
  onSave: (next: WorkspaceSettings) => void;
}

export function SettingsGeneralTemplate({
  workspace,
  onSave,
}: Readonly<SettingsGeneralTemplateProps>) {
  const { toast } = useToast();
  const [values, setValues] = useState(workspace);
  const [dirty, setDirty] = useState(false);
  const [nameError, setNameError] = useState<string>();

  const save = () => {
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
            onChange={(e) => {
              setValues((v) => ({ ...v, name: e.target.value }));
              setNameError(undefined);
              setDirty(true);
            }}
          />
          <TextArea
            label="Description"
            className="mt-3"
            value={values.description}
            onChange={(e) => {
              setValues((v) => ({ ...v, description: e.target.value }));
              setDirty(true);
            }}
          />
          <Select
            label="Region"
            className="mt-3"
            value={values.region}
            helperText="Data residency — locked by the Data residency policy."
            onChange={(e) => {
              setValues((v) => ({ ...v, region: e.target.value }));
              setDirty(true);
            }}
          >
            <option>Australia (ap-southeast-2)</option>
          </Select>
          <div className="mt-3.5 flex justify-end">
            <Button variant="gradient" size="md" disabled={!dirty} onClick={save}>
              Save
            </Button>
          </div>
        </SideCard>
      </div>
    </main>
  );
}
