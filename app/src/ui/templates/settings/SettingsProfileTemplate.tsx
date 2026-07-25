"use client";

import { useState } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Button } from "@ui/atoms/Button";
import { Pill } from "@ui/atoms/Pill";
import { Select } from "@ui/atoms/select/Select";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

/**
 * SettingsProfileTemplate — the mock's `#sub-set-profile`: identity card with
 * Sign out, the role/title preset select (the list later drives role-based
 * onboarding education flows) and the save-per-card dirty-state pattern.
 */
export interface ProfileUser {
  name: string;
  email: string;
  initials: string;
  workspaceRole: string;
  /** The selected role preset, e.g. "Founder / GM". */
  rolePreset: string;
}

export interface SettingsProfileTemplateProps {
  user: ProfileUser;
  onSignOut: () => void;
  onSave: (rolePreset: string) => void;
}

/** The mock's preset role list — a select, not free text (batch-1 item 14). */
export const ROLE_PRESETS = [
  "Founder / GM",
  "Operations manager",
  "Front-of-house lead",
  "Head barista",
  "Chef / kitchen lead",
  "Finance & payroll",
  "Systems & data admin",
  "Compliance officer",
] as const;

export function SettingsProfileTemplate({
  user,
  onSignOut,
  onSave,
}: Readonly<SettingsProfileTemplateProps>) {
  const { toast } = useToast();
  const [role, setRole] = useState(user.rolePreset);
  const [dirty, setDirty] = useState(false);

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[640px]">
        <PageHeader
          eyebrow="Settings"
          title="Profile & preferences"
          sub="You, across this workspace."
        />
        <SideCard title="Identity">
          <div className="flex items-center gap-3">
            <Avatar name={user.initials} size={44} />
            <div className="flex-1">
              <div className="text-[15px] font-semibold">
                {user.name} <Pill className="ml-1">{user.workspaceRole}</Pill>
              </div>
              <div className="text-md text-text-subtle">{user.email}</div>
            </div>
            <Button onClick={onSignOut}>Sign out</Button>
          </div>
          <Select
            label="Role / title"
            className="mt-3"
            value={role}
            helperText="Weave uses your role to tailor what it teaches you and which flows it surfaces."
            onChange={(e) => {
              setRole(e.target.value);
              setDirty(true);
            }}
          >
            {ROLE_PRESETS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
          <div className="mt-3.5 flex justify-end">
            <Button
              variant="gradient"
              size="md"
              disabled={!dirty}
              onClick={() => {
                setDirty(false);
                onSave(role);
                toast(
                  "success",
                  `Profile saved — as ${role}, Weave will tailor what it teaches you.`,
                );
              }}
            >
              Save
            </Button>
          </div>
        </SideCard>
      </div>
    </main>
  );
}
