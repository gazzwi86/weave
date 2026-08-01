"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Tooltip } from "@ui/atoms/Tooltip";
import {
  filterPalette,
  type PaletteItem,
} from "@ui/organisms/command-palette/CommandPalette";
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

/** Group a flat option list by its `group` field, "" for ungrouped — shared
 * by CheckboxGroup and EntityLinkPicker so the grouped-row markup exists once. */
function groupOptions(
  options: readonly { id: string; label: string; group?: string }[],
): [string, { id: string; label: string }[]][] {
  const groups = new Map<string, { id: string; label: string }[]>();
  for (const opt of options) {
    const key = opt.group ?? "";
    const list = groups.get(key) ?? [];
    list.push(opt);
    groups.set(key, list);
  }
  return [...groups.entries()];
}

/** The scrollable grouped on/off rows — the shared body of CheckboxGroup and
 * EntityLinkPicker's filtered results. */
function GroupedCheckboxList({
  options,
  selected,
  onToggle,
}: Readonly<{
  options: readonly { id: string; label: string; group?: string }[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}>) {
  const selectedSet = new Set(selected);
  return (
    <div className="max-h-[180px] overflow-y-auto rounded-md border border-border-soft p-2">
      {groupOptions(options).map(([group, opts]) => (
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
  );
}

/** Grouped checkbox list — the same UX decision as goals' entity picker: a
 * scannable list of on/off rows beats a multi-select nobody discovers ⌘-click on. */
function CheckboxGroup({
  legend,
  helperText,
  tooltip,
  options,
  selected,
  onToggle,
}: Readonly<{
  legend: string;
  helperText?: string;
  tooltip?: ReactNode;
  options: readonly { id: string; label: string; group?: string }[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}>) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1 flex items-center gap-1.5 p-0 text-sm font-medium text-text">
        {legend}
        {tooltip}
      </legend>
      {helperText !== undefined && (
        <p className="m-0 mb-1 text-xs text-text-subtle">{helperText}</p>
      )}
      {options.length === 0 ? (
        <p className="m-0 text-sm text-text-subtle">Nothing to link yet.</p>
      ) : (
        <GroupedCheckboxList options={options} selected={selected} onToggle={onToggle} />
      )}
    </fieldset>
  );
}

/** The body under the search input: empty-corpus message, no-match message,
 * or the filtered grouped list — pulled out so EntityLinkPicker's render
 * doesn't nest ternaries (sonarjs/no-nested-conditional). */
function EntityLinkResults({
  empty,
  noMatch,
  query,
  options,
  selected,
  onToggle,
}: Readonly<{
  empty: boolean;
  noMatch: boolean;
  query: string;
  options: readonly { id: string; label: string; group?: string }[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}>) {
  if (empty) return <p className="m-0 text-sm text-text-subtle">Nothing to link yet.</p>;
  if (noMatch)
    return <p className="m-0 text-sm text-text-subtle">No entities match “{query}”.</p>;
  return (
    <GroupedCheckboxList options={options} selected={selected} onToggle={onToggle} />
  );
}

/**
 * EntityLinkPicker — the "Linked entities" field. A plain grouped checkbox
 * list stopped working once a workspace has 30+ unlinked entities (real
 * report: a term with "no way in the form of relating it to an entity" once
 * the list scrolled past a screenful). Selected entities surface as removable
 * chips above the input so the current selection stays visible while a fuzzy
 * search narrows the checkbox list below. Search-to-filter, not a
 * token-input, so ticking stays the only way to add or remove.
 */
function EntityLinkPicker({
  legend,
  helperText,
  options,
  selected,
  onToggle,
}: Readonly<{
  legend: string;
  helperText?: string;
  options: readonly TermEntityOption[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}>) {
  const [query, setQuery] = useState("");
  const inputId = useId();
  const countId = useId();
  const byId = new Map(options.map((o) => [o.id, o]));
  const selectedOptions = selected
    .map((id) => byId.get(id))
    .filter((o): o is TermEntityOption => o !== undefined);

  const q = query.trim();
  const filtered =
    q === ""
      ? options
      : filterPalette(
          options.map((o): PaletteItem => ({
            id: o.id,
            group: o.kindLabel,
            name: o.label,
            type: o.kindLabel,
          })),
          q,
        )
          .map((it) => byId.get(it.id))
          .filter((o): o is TermEntityOption => o !== undefined);

  const filteredGroupOptions = filtered.map((o) => ({
    id: o.id,
    label: o.label,
    group: o.kindLabel,
  }));

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-medium text-text">{legend}</legend>
      {helperText !== undefined && (
        <p className="m-0 mb-1 text-xs text-text-subtle">{helperText}</p>
      )}
      {selectedOptions.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {selectedOptions.map((opt) => (
            <li key={opt.id}>
              <span className="inline-flex items-center gap-1 rounded-full border border-border-soft bg-raised py-0.5 pr-1 pl-2 text-xs text-text">
                {opt.label}
                <button
                  type="button"
                  aria-label={`Remove ${opt.label}`}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-text-subtle hover:bg-hover hover:text-danger"
                  onClick={() => {
                    onToggle(opt.id);
                  }}
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {options.length > 0 && (
        <>
          <label htmlFor={inputId} className="sr-only">
            Search entities to link
          </label>
          <input
            id={inputId}
            type="text"
            placeholder="Search entities…"
            value={query}
            aria-describedby={countId}
            className="w-full rounded-md border border-border-strong bg-raised px-[11px] py-[7px] text-sm text-text outline-none placeholder:text-text-subtle focus:border-accent"
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
          <p id={countId} aria-live="polite" className="sr-only">
            {filtered.length} of {options.length} entities shown
          </p>
        </>
      )}
      <EntityLinkResults
        empty={options.length === 0}
        noMatch={filtered.length === 0}
        query={query}
        options={filteredGroupOptions}
        selected={selected}
        onToggle={onToggle}
      />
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
  const broaderId = useId();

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
        <div className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5">
            <label htmlFor={broaderId} className="text-sm font-semibold text-text-muted">
              Broader term
            </label>
            <Tooltip title="Broader term" how="Stored as skos:broader.">
              The more general term this one sits under. “Flat white” sits under “Espresso
              drink”. Pick at most one.
            </Tooltip>
          </span>
          <Select
            id={broaderId}
            value={broader}
            helperText="Optional."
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
        </div>
        <CheckboxGroup
          legend="Narrower terms"
          helperText="Optional."
          tooltip={
            <Tooltip title="Narrower terms" how="Stored as skos:narrower.">
              The inverse of Broader term: more specific terms that sit under this one.
              “Espresso drink” lists “Flat white” as a narrower term. Pick as many as
              apply.
            </Tooltip>
          }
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
        <EntityLinkPicker
          legend="Linked entities"
          helperText="weave:describes — the graph nodes this term defines."
          options={entityOptions}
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
