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
  /** create = a brand-new custom type; extend = add properties to an existing type. */
  mode: "create" | "extend";
  /** Existing type label (extend mode) — shown read-only. */
  targetLabel?: string;
  strata: readonly { id: string; label: string }[];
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
  strata,
  onClose,
  onSave,
}: Readonly<TypeFormDrawerProps>) {
  const [name, setName] = useState("");
  const [stratum, setStratum] = useState(strata[0]?.id ?? "");
  const [solid, setSolid] = useState("cube");
  const [description, setDescription] = useState("");
  const [rows, setRows] = useState<TypeDraftProperty[]>([emptyProperty()]);
  const [error, setError] = useState<string | undefined>(undefined);

  const extend = mode === "extend";
  const changeRow = (index: number, patch: Partial<TypeDraftProperty>) => {
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  };
  const removeRow = (index: number) => {
    setRows((current) => current.filter((_, i) => i !== index));
  };
  const save = () => {
    const cleaned = rows.filter((row) => row.key.trim() !== "");
    if (!extend && name.trim() === "") {
      setError("Give the type a name.");
      return;
    }
    setError(undefined);
    onSave({
      name: extend ? (targetLabel ?? "") : name.trim(),
      stratum,
      solid,
      description: description.trim(),
      properties: cleaned,
    });
  };

  return (
    <Drawer
      open={open}
      title={extend ? `Add properties — ${targetLabel ?? ""}` : "New custom type"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={save}>
            {extend ? "Add properties" : "Create type"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!extend && (
          <>
            <TextInput
              label="Type name *"
              placeholder="e.g. Menu item"
              value={name}
              error={error}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            <Select
              label="Stratum"
              value={stratum}
              onChange={(event) => {
                setStratum(event.target.value);
              }}
            >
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
            {/* Built-in types are read-only — the picker only exists for new custom types. */}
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
