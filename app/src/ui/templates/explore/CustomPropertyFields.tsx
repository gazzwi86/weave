"use client";

import { Select } from "@ui/atoms/select/Select";
import { TextInput } from "@ui/atoms/TextInput";

import type { CustomPropertyDef } from "./types";

/**
 * CustomPropertyFields — the type-driven custom-property input group shared by
 * the entity create and edit drawers. Renders one control per property the
 * picked type defines: enum/boolean via the Select atom, text/number/date via
 * TextInput. Collected values flow up through `onChange` keyed by PropertyDef.key.
 */
export interface CustomPropertyFieldsProps {
  defs: readonly CustomPropertyDef[];
  values: Readonly<Record<string, string>>;
  onChange: (key: string, value: string) => void;
}

const TEXT_TYPE: Record<string, string> = {
  number: "number",
  date: "date",
  text: "text",
};

function labelFor(def: CustomPropertyDef): string {
  return def.required ? `${def.label} *` : def.label;
}

function PropertyField({
  def,
  value,
  onChange,
}: Readonly<{
  def: CustomPropertyDef;
  value: string;
  onChange: (value: string) => void;
}>) {
  const label = labelFor(def);
  if (def.kind === "enum") {
    return (
      <Select
        label={label}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        <option value="">Pick a value…</option>
        {(def.options ?? []).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </Select>
    );
  }
  if (def.kind === "boolean") {
    return (
      <Select
        label={label}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        <option value="">—</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </Select>
    );
  }
  return (
    <TextInput
      label={label}
      type={TEXT_TYPE[def.kind] ?? "text"}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

export function CustomPropertyFields({
  defs,
  values,
  onChange,
}: Readonly<CustomPropertyFieldsProps>) {
  if (defs.length === 0) return null;
  return (
    <div className="flex flex-col gap-4 border-t border-border-soft pt-4">
      <div className="text-xs font-semibold tracking-[.06em] text-text-subtle uppercase">
        Custom properties
      </div>
      {defs.map((def) => (
        <PropertyField
          key={def.key}
          def={def}
          value={values[def.key] ?? ""}
          onChange={(next) => {
            onChange(def.key, next);
          }}
        />
      ))}
    </div>
  );
}
