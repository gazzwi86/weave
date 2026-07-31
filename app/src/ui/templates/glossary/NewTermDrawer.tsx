"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import type { Term } from "@/lib/schemas/terms";

/** One linkable entity, as the checkbox picker groups it. */
export interface TermEntityOption {
  id: string;
  label: string;
  kindLabel: string;
}

/** Everything the drawer collects, whether creating or editing a term. */
export interface TermFormValues {
  term: string;
  definition: string;
  aka: string[];
  broader: string;
  narrower: string[];
  related: string[];
  entities: string[];
}

/** The drawer's starting field values: blank for a new term, the term's own
 * fields when editing (`aka` joined for the comma-separated text input).
 * Pulled out of the component so its run of `?? ` defaults don't count
 * against NewTermDrawer's own complexity budget. */
function initialValuesFor(term: Term | null): {
  name: string;
  definition: string;
  aka: string;
  broader: string;
  narrower: string[];
  related: string[];
  entities: string[];
} {
  return {
    name: term?.term ?? "",
    definition: term?.definition ?? "",
    aka: term?.aka.join(", ") ?? "",
    broader: term?.broader ?? "",
    narrower: [...(term?.narrower ?? [])],
    related: [...(term?.related ?? [])],
    entities: [...(term?.entities ?? [])],
  };
}

/** Toggle `id` in a string list — pulled out of the component so no toggle
 * handler needs a curried closure (keeps sonarjs's function-nesting happy). */
function toggleId(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((v) => v !== id) : [...list, id];
}

/** Grouped checkbox list — the same UX decision as goals' entity picker: a
 * scannable list of on/off rows beats a multi-select nobody discovers ⌘-click on. */
function CheckboxGroup({
  legend,
  helperText,
  options,
  selected,
  onToggle,
}: Readonly<{
  legend: string;
  helperText?: string;
  options: readonly { id: string; label: string; group?: string }[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}>) {
  const selectedSet = new Set(selected);
  const groups = new Map<string, { id: string; label: string }[]>();
  for (const opt of options) {
    const key = opt.group ?? "";
    const list = groups.get(key) ?? [];
    list.push(opt);
    groups.set(key, list);
  }
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-medium text-text">{legend}</legend>
      {helperText !== undefined && (
        <p className="m-0 mb-1 text-xs text-text-subtle">{helperText}</p>
      )}
      {options.length === 0 ? (
        <p className="m-0 text-sm text-text-subtle">Nothing to link yet.</p>
      ) : (
        <div className="max-h-[180px] overflow-y-auto rounded-md border border-border-soft p-2">
          {[...groups.entries()].map(([group, opts]) => (
            <div key={group === "" ? "_" : group} className="mb-1.5 last:mb-0">
              {group !== "" && (
                <div className="mb-0.5 text-2xs font-semibold tracking-[.06em] text-text-subtle uppercase">
                  {group}
                </div>
              )}
              {opts.map((opt) => (
                <label
                  key={opt.id}
                  className="flex cursor-pointer items-center gap-1.5 py-0.5 text-sm text-text"
                >
                  <input
                    type="checkbox"
                    checked={selectedSet.has(opt.id)}
                    onChange={() => {
                      onToggle(opt.id);
                    }}
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/**
 * NewTermDrawer — the "+ New term" aside (T3-glossary: the only prior path
 * to creating a term was a 5-hop detour through Explore's draft-term flow),
 * now doubling as the edit drawer (`term` prop, GoalDrawer's create/edit
 * pattern) so the pencil action on a term row has somewhere to land.
 *
 * Term + definition are required; everything else is optional, matching
 * `NewTermSchema`/`UpdateTermSchema`. Created terms always land `unconfirmed`
 * (server-side). Linked entities and related/narrower terms are checkbox
 * lists rather than multi-selects — same UX decision as the goals link picker.
 */
export interface NewTermDrawerProps {
  open: boolean;
  /** The term being edited, or null for a new term. */
  term: Term | null;
  /** Existing term names — the broader/narrower/related pickers and the dup check. */
  existingTerms: readonly string[];
  /** Entities the checkbox picker offers, grouped by kind. */
  entityOptions: readonly TermEntityOption[];
  saving: boolean;
  onClose: () => void;
  onSave: (input: TermFormValues) => void;
}

export function NewTermDrawer({
  open,
  term,
  existingTerms,
  entityOptions,
  saving,
  onClose,
  onSave,
}: Readonly<NewTermDrawerProps>) {
  const editing = term !== null;
  const initial = initialValuesFor(term);
  const [name, setName] = useState(initial.name);
  const [definition, setDefinition] = useState(initial.definition);
  const [aka, setAka] = useState(initial.aka);
  const [broader, setBroader] = useState(initial.broader);
  const [narrower, setNarrower] = useState<string[]>(initial.narrower);
  const [related, setRelated] = useState<string[]>(initial.related);
  const [entities, setEntities] = useState<string[]>(initial.entities);
  const [errors, setErrors] = useState<{ term?: string; definition?: string }>({});

  const save = () => {
    const trimmed = name.trim();
    const nextErrors: { term?: string; definition?: string } = {};
    if (trimmed === "") nextErrors.term = "Give the term a name.";
    else if (
      !editing &&
      existingTerms.some((t) => t.toLowerCase() === trimmed.toLowerCase())
    )
      nextErrors.term = "A term with this name already exists.";
    if (definition.trim() === "") nextErrors.definition = "Give the term a definition.";
    setErrors(nextErrors);
    if (nextErrors.term !== undefined || nextErrors.definition !== undefined) return;
    onSave({
      term: trimmed,
      definition: definition.trim(),
      aka: aka
        .split(",")
        .map((a) => a.trim())
        .filter((a) => a !== ""),
      broader,
      narrower,
      related,
      entities,
    });
  };

  // Closed drawer renders nothing — its option lists would otherwise duplicate
  // term names in the DOM (native <dialog> keeps children mounted when closed).
  if (!open) return null;

  const otherTerms = existingTerms.filter((t) => t !== term?.term);
  const entityGroupOptions = entityOptions.map((o) => ({
    id: o.id,
    label: o.label,
    group: o.kindLabel,
  }));
  const termOptions = otherTerms.map((t) => ({ id: t, label: t }));

  let saveLabel = editing ? "Save changes" : "Create term";
  if (saving) saveLabel = "Saving…";

  return (
    <Drawer
      open={open}
      title={editing ? `Edit term — ${term.term}` : "New term"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={save} disabled={saving}>
            {saveLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <TextInput
          label="Term *"
          placeholder="e.g. Batch brew"
          value={name}
          error={errors.term}
          disabled={editing}
          helperText={editing ? "The term name is fixed once created." : undefined}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <TextArea
          label="Definition *"
          placeholder="What does it mean, in a sentence a new hire would understand?"
          value={definition}
          error={errors.definition}
          onChange={(event) => {
            setDefinition(event.target.value);
          }}
        />
        <TextInput
          label="Also known as"
          placeholder="Comma-separated aliases"
          helperText="skos:altLabel — optional."
          value={aka}
          onChange={(event) => {
            setAka(event.target.value);
          }}
        />
        <Select
          label="Broader term"
          value={broader}
          helperText="skos:broader — optional."
          onChange={(event) => {
            setBroader(event.target.value);
          }}
        >
          <option value="">None</option>
          {otherTerms.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
        <CheckboxGroup
          legend="Narrower terms"
          helperText="skos:narrower — optional."
          options={termOptions}
          selected={narrower}
          onToggle={(id) => {
            setNarrower((cur) => toggleId(cur, id));
          }}
        />
        <CheckboxGroup
          legend="Related terms"
          helperText="skos:related — optional."
          options={termOptions}
          selected={related}
          onToggle={(id) => {
            setRelated((cur) => toggleId(cur, id));
          }}
        />
        <CheckboxGroup
          legend="Linked entities"
          helperText="weave:describes — the graph nodes this term defines."
          options={entityGroupOptions}
          selected={entities}
          onToggle={(id) => {
            setEntities((cur) => toggleId(cur, id));
          }}
        />
        {!editing && (
          <p className="m-0 text-sm text-text-subtle">
            New terms land <b>unconfirmed</b> until a steward signs off.
          </p>
        )}
      </div>
    </Drawer>
  );
}
