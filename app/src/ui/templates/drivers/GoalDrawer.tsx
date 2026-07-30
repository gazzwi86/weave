"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import type { Goal } from "@/lib/schemas/drivers";

/** \{id,name\} pickable option. */
export interface GoalOption {
  id: string;
  name: string;
}
/** Entity options grouped by stratum for the links multi-select. */
export interface GoalOptionGroup {
  label: string;
  options: readonly GoalOption[];
}

export interface GoalFormValues {
  name: string;
  measure: string;
  driver: string;
  links: string[];
}

export interface GoalDrawerProps {
  open: boolean;
  /** The goal being edited, or null for a new goal. */
  goal: Goal | null;
  /** Constraint drivers this goal can hang off. */
  driverOptions: readonly GoalOption[];
  /** Entities (by stratum) the goal links to. */
  linkGroups: readonly GoalOptionGroup[];
  onClose: () => void;
  onSave: (values: GoalFormValues) => void;
}

/**
 * GoalDrawer — add / edit a measurable goal in the right-hand aside pattern
 * (batch3-4: forms are drawers, NOT modals). Name is required; the driver and
 * linked entities are optional selects prefilled from the graph. The parent
 * remounts this via `key` on each open, so state initialises straight from the
 * `goal` prop — no reset effect.
 */
export function GoalDrawer({
  open,
  goal,
  driverOptions,
  linkGroups,
  onClose,
  onSave,
}: Readonly<GoalDrawerProps>) {
  const [name, setName] = useState(goal?.name ?? "");
  const [measure, setMeasure] = useState(goal?.measure ?? "");
  const [driver, setDriver] = useState(goal?.driver ?? "");
  const [links, setLinks] = useState<string[]>(goal === null ? [] : [...goal.links]);
  const [error, setError] = useState<string | undefined>(undefined);

  const submit = () => {
    if (name.trim() === "") {
      setError("Give the goal a name.");
      return;
    }
    onSave({ name: name.trim(), measure: measure.trim(), driver, links });
  };

  return (
    <Drawer
      open={open}
      title={goal === null ? "New goal" : `Edit goal — ${goal.name}`}
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="target" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={submit}>
            {goal === null ? "Add goal" : "Save goal"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <TextInput
          label="Goal"
          placeholder="e.g. 5,000 loyalty members by Q4"
          value={name}
          error={error}
          onChange={(e) => {
            setName(e.target.value);
            if (error !== undefined) setError(undefined);
          }}
        />
        <TextInput
          label="How it's measured"
          placeholder="e.g. active members in the loyalty ledger ≥ 5,000"
          helperText="The metric that tells you the goal is met."
          value={measure}
          onChange={(e) => {
            setMeasure(e.target.value);
          }}
        />
        <Select
          label="Driver"
          helperText="The company-level constraint or initiative this goal supports."
          value={driver}
          onChange={(e) => {
            setDriver(e.target.value);
          }}
        >
          <option value="">— none —</option>
          {driverOptions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
        <Select
          label="Linked entities"
          helperText="Hold ⌘/Ctrl to pick several — the components, processes and data this goal moves."
          multiple
          size={8}
          value={links}
          onChange={(e) => {
            setLinks([...e.target.selectedOptions].map((o) => o.value));
          }}
        >
          {linkGroups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>
    </Drawer>
  );
}
