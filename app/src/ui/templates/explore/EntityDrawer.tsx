"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import type { StratumMeta } from "@ui/organisms/graph-canvas/model";

import { Chip } from "@ui/atoms/Chip";

import { CustomPropertyFields } from "./CustomPropertyFields";
import type { ExploreKindMeta, NewEntityInput } from "./types";

/**
 * EntityDrawer — the "New entity" / "Edit entity" form as a right-hand drawer
 * (wave-7 form-pattern directive: asides, not modals). Name + type are required
 * with inline validation; the type select groups kinds by stratum. When the
 * picked type defines custom properties, its input group renders below
 * Description. Serves both create (no `initial`) and edit (`initial` prefilled,
 * `mode="edit"`); the explore canvas uses create, the Entities page uses edit.
 */
export interface EntityDrawerProps {
  open: boolean;
  strata: Readonly<Record<string, StratumMeta>>;
  kinds: Readonly<Record<string, ExploreKindMeta>>;
  /** Existing domain names — derived from the node list by the caller. */
  domains: readonly string[];
  /** Tags already in use — datalist suggestions, derived from the node list. */
  allTags?: readonly string[];
  /** Prefill for edit mode; absent = a blank create form. */
  initial?: NewEntityInput;
  mode?: "create" | "edit";
  onClose: () => void;
  onSave: (input: NewEntityInput) => void;
}

/** Stratum-grouped <option>s for the Type select — kept out of EntityDrawer. */
function KindOptions({
  strata,
  kinds,
}: Readonly<{
  strata: Readonly<Record<string, StratumMeta>>;
  kinds: Readonly<Record<string, ExploreKindMeta>>;
}>) {
  return (
    <>
      <option value="">Pick a type…</option>
      {Object.entries(strata).map(([stratumId, stratum]) => (
        <optgroup key={stratumId} label={stratum.label}>
          {Object.entries(kinds)
            .filter(([, k]) => k.stratum === stratumId)
            .map(([kindId, k]) => (
              <option key={kindId} value={kindId}>
                {k.label}
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

/** Free-form tag chips: type, Enter or Add to attach, × to detach. */
function TagsField({
  tags,
  allTags,
  onChange,
}: Readonly<{
  tags: readonly string[];
  allTags: readonly string[];
  onChange: (next: readonly string[]) => void;
}>) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const tag = draft.trim();
    setDraft("");
    if (tag === "" || tags.includes(tag)) return;
    onChange([...tags, tag]);
  };
  return (
    <div>
      <div className="flex items-end gap-2">
        <TextInput
          label="Tags"
          className="flex-1"
          placeholder="e.g. compliance — Enter adds it"
          value={draft}
          list="entity-tag-suggestions"
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            add();
          }}
        />
        {/* ponytail: fixed datalist id — one drawer mounts at a time. */}
        <datalist id="entity-tag-suggestions">
          {allTags
            .filter((t) => !tags.includes(t))
            .map((t) => (
              <option key={t} value={t} />
            ))}
        </datalist>
        <Button variant="line" size="md" className="mb-px" onClick={add}>
          Add
        </Button>
      </div>
      {tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <Chip
              key={tag}
              label={tag}
              onRemove={() => {
                onChange(tags.filter((t) => t !== tag));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function EntityDrawer({
  open,
  strata,
  kinds,
  domains,
  allTags = [],
  initial,
  mode = "create",
  onClose,
  onSave,
}: Readonly<EntityDrawerProps>) {
  // ponytail: state seeds once from `initial` — callers remount (open toggles) to
  // switch rows, so row-to-row Edit without closing won't refresh fields (mock ok).
  const seed = {
    name: "",
    kind: "",
    domain: "Company-wide",
    description: "",
    ...initial,
  };
  const [name, setName] = useState(seed.name);
  const [kind, setKind] = useState(seed.kind);
  const [domain, setDomain] = useState(seed.domain);
  const [description, setDescription] = useState(seed.description);
  const [values, setValues] = useState<Record<string, string>>(initial?.values ?? {});
  const [tags, setTags] = useState<readonly string[]>(initial?.tags ?? []);
  const [errors, setErrors] = useState<{ name?: string; kind?: string }>({});

  const activeKind = new Map(Object.entries(kinds)).get(kind);
  const kindHint = activeKind?.description;
  const propertyDefs = activeKind?.properties ?? [];

  const save = () => {
    const nextErrors: { name?: string; kind?: string } = {};
    if (name.trim() === "") nextErrors.name = "Give the entity a name.";
    if (kind === "") nextErrors.kind = "Pick a type.";
    setErrors(nextErrors);
    if (nextErrors.name !== undefined || nextErrors.kind !== undefined) return;
    const base = { name: name.trim(), kind, domain, description: description.trim() };
    // Omit values/tags when empty so plain entities keep their plain payload.
    onSave({
      ...base,
      ...(Object.keys(values).length > 0 ? { values } : {}),
      ...(tags.length > 0 ? { tags } : {}),
    });
  };

  const editing = mode === "edit";
  return (
    <Drawer
      open={open}
      title={editing ? "Edit entity" : "New entity"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={save}>
            {editing ? "Save changes" : "Add to draft"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <TextInput
          label="Name *"
          placeholder="e.g. Gift card ledger"
          value={name}
          error={errors.name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <Select
          label="Type *"
          value={kind}
          error={errors.kind}
          helperText={kindHint}
          onChange={(event) => {
            setKind(event.target.value);
          }}
        >
          <KindOptions strata={strata} kinds={kinds} />
        </Select>
        <Select
          label="Domain"
          value={domain}
          helperText="Which part of the business owns this."
          onChange={(event) => {
            setDomain(event.target.value);
          }}
        >
          {domains.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Select>
        <TextArea
          label="Description"
          placeholder="What is it, in a sentence a new hire would understand?"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
        />
        <TagsField tags={tags} allTags={allTags} onChange={setTags} />
        <CustomPropertyFields
          defs={propertyDefs}
          values={values}
          onChange={(key, value) => {
            setValues((current) => ({ ...current, [key]: value }));
          }}
        />
      </div>
    </Drawer>
  );
}
