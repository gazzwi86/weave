"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { SolidPicker } from "@ui/molecules/solid-picker/SolidPicker";
import { Drawer } from "@ui/organisms/feedback/Drawer";

/** One custom-property definition being authored. */
export interface TypeDraftProperty {
  key: string;
  label: string;
  kind: "text" | "number" | "enum" | "boolean" | "date";
  required: boolean;
}

export interface TypeDraft {
  name: string;
  stratum: string;
  /** The 3D solid signing the type on the canvas (create mode; extend keeps the built-in's). */
  solid: string;
  description: string;
  properties: TypeDraftProperty[];
}

export interface TypeFormDrawerProps {
  open: boolean;
  /** create = a brand-new custom type; extend = add properties to an existing type
   * (built-in included); edit = the full form on an existing CUSTOM type. */
  mode: "create" | "extend" | "edit";
  /** Existing type label (extend mode) — shown read-only. */
  targetLabel?: string;
  /** Prefill for edit mode — the type's current label/stratum/description/solid/properties. */
  initial?: TypeDraft;
  strata: readonly { id: string; label: string }[];
  /** Server-side rejection (e.g. a 409/400) surfaced back into the drawer, which
   * stays open — `onSave` doesn't know whether the stage succeeded. */
  submitError?: string;
  /** In-flight save — disables the Save button so a slow stage can't double-fire. */
  saving?: boolean;
  onClose: () => void;
  onSave: (draft: TypeDraft) => void;
}

const PROPERTY_KINDS: readonly TypeDraftProperty["kind"][] = [
  "text",
  "number",
  "enum",
  "boolean",
  "date",
];

const emptyProperty = (): TypeDraftProperty => ({
  key: "",
  label: "",
  kind: "text",
  required: false,
});

/** One `?.`/`??` fallback per field directly in the component body counts as its own
 * branch against `TypeFormDrawer`'s complexity ceiling (.SPEC.md §11) — five fields'
 * worth of that is most of the budget on its own, so it is one function call instead. */
function initialDraft(initial: TypeDraft | undefined): {
  name: string;
  stratum: string;
  solid: string;
  description: string;
  rows: TypeDraftProperty[];
} {
  return {
    name: initial?.name ?? "",
    stratum: initial?.stratum ?? "",
    solid: initial?.solid ?? "cube",
    description: initial?.description ?? "",
    rows: initial?.properties ?? [emptyProperty()],
  };
}

const titleFor = (mode: TypeFormDrawerProps["mode"], targetLabel: string | undefined) =>
  ({
    create: "New custom type",
    extend: `Add properties — ${targetLabel ?? ""}`,
    edit: `Edit — ${targetLabel ?? ""}`,
  })[mode];

/** Pulled out of the component so its branching doesn't count against
 * `TypeFormDrawer`'s own complexity ceiling (.SPEC.md §11) — pure validate-then-build,
 * no state. `null` fields mean "not shown" (extend mode skips both). */
function validateDraft(input: {
  mode: TypeFormDrawerProps["mode"];
  name: string;
  targetLabel: string | undefined;
  stratum: string;
  solid: string;
  description: string;
  rows: readonly TypeDraftProperty[];
}): { nameError?: string; stratumError?: string; draft?: TypeDraft } {
  const showFullFields = input.mode !== "extend";
  const nameInvalid = showFullFields && input.name.trim() === "";
  const stratumInvalid = showFullFields && input.stratum === "";
  if (nameInvalid || stratumInvalid) {
    return {
      nameError: nameInvalid ? "Give the type a name." : undefined,
      stratumError: stratumInvalid ? "Choose a stratum." : undefined,
    };
  }
  return {
    draft: {
      name: input.mode === "extend" ? (input.targetLabel ?? "") : input.name.trim(),
      stratum: input.stratum,
      solid: input.solid,
      description: input.description.trim(),
      properties: input.rows.filter((row) => row.key.trim() !== ""),
    },
  };
}

/** The repeatable custom-property field group — the definition UI. */
function PropertyRows({
  rows,
  onChange,
  onRemove,
}: Readonly<{
  rows: readonly TypeDraftProperty[];
  onChange: (index: number, patch: Partial<TypeDraftProperty>) => void;
  onRemove: (index: number) => void;
}>) {
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, index) => (
        <div
          key={index}
          className="flex flex-col gap-2 rounded-md border border-border-soft p-2.5"
        >
          <div className="flex gap-2">
            <TextInput
              label="Key"
              placeholder="sla"
              value={row.key}
              className="flex-1"
              onChange={(event) => {
                onChange(index, { key: event.target.value });
              }}
            />
            <TextInput
              label="Label"
              placeholder="SLA tier"
              value={row.label}
              className="flex-1"
              onChange={(event) => {
                onChange(index, { label: event.target.value });
              }}
            />
          </div>
          <div className="flex items-end gap-2">
            <Select
              label="Type"
              value={row.kind}
              className="flex-1"
              onChange={(event) => {
                onChange(index, {
                  kind: event.target.value as TypeDraftProperty["kind"],
                });
              }}
            >
              {PROPERTY_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {kind}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-1.5 py-2 text-sm text-text-muted">
              <input
                type="checkbox"
                checked={row.required}
                onChange={(event) => {
                  onChange(index, { required: event.target.checked });
                }}
              />
              Required
            </label>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onRemove(index);
              }}
            >
              Remove
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function TypeFormDrawer({
  open,
  mode,
  targetLabel,
  initial,
  strata,
  submitError,
  saving = false,
  onClose,
  onSave,
}: Readonly<TypeFormDrawerProps>) {
  const [seed] = useState(() => initialDraft(initial));
  const [name, setName] = useState(seed.name);
  // No silent default — an unchosen stratum stays "" until the user picks one,
  // even though `strata[0]` exists, so a create can't slip through unlabeled.
  const [stratum, setStratum] = useState(seed.stratum);
  const [solid, setSolid] = useState(seed.solid);
  const [description, setDescription] = useState(seed.description);
  const [rows, setRows] = useState<TypeDraftProperty[]>(seed.rows);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [stratumError, setStratumError] = useState<string | undefined>(undefined);

  const showFullFields = mode !== "extend";
  const changeRow = (index: number, patch: Partial<TypeDraftProperty>) => {
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  };
  const removeRow = (index: number) => {
    setRows((current) => current.filter((_, i) => i !== index));
  };
  const save = () => {
    const result = validateDraft({
      mode,
      name,
      targetLabel,
      stratum,
      solid,
      description,
      rows,
    });
    setNameError(result.nameError);
    setStratumError(result.stratumError);
    if (result.draft !== undefined) onSave(result.draft);
  };

  const saveLabels = {
    create: "Create type",
    extend: "Add properties",
    edit: "Save changes",
  };

  return (
    <Drawer
      open={open}
      title={titleFor(mode, targetLabel)}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" disabled={saving} onClick={save}>
            {saving ? "Saving…" : saveLabels[mode]}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {submitError !== undefined && (
          <p role="alert" className="m-0 text-sm text-danger">
            {submitError}
          </p>
        )}
        {showFullFields && (
          <>
            <TextInput
              label="Type name *"
              placeholder="e.g. Menu item"
              value={name}
              error={nameError}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            <Select
              label="Stratum *"
              value={stratum}
              error={stratumError}
              onChange={(event) => {
                setStratum(event.target.value);
              }}
            >
              <option value="" disabled>
                Choose a stratum…
              </option>
              {strata.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
            <TextArea
              label="Description"
              placeholder="What kind of business thing is this?"
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
              }}
            />
            {/* Built-in types are read-only — the picker only exists for custom types. */}
            <SolidPicker value={solid} onChange={setSolid} />
          </>
        )}
        <div className="flex items-center justify-between border-t border-border-soft pt-4">
          <span className="text-xs font-semibold tracking-[.06em] text-text-subtle uppercase">
            Custom properties
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setRows((current) => [...current, emptyProperty()]);
            }}
          >
            + Add property
          </Button>
        </div>
        <PropertyRows rows={rows} onChange={changeRow} onRemove={removeRow} />
      </div>
    </Drawer>
  );
}
