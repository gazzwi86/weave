"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import type { NewTerm } from "@/lib/schemas/terms";

/**
 * NewTermDrawer — the "+ New term" aside (T3-glossary: the only prior path
 * to creating a term was a 5-hop detour through Explore's draft-term flow).
 * Term + definition are required; `aka` and `broader` are optional, matching
 * `NewTermSchema`. Created terms always land `unconfirmed` (server-side) —
 * `narrower`/`related`/`entities` start empty and get linked later from
 * Explore or the term drawer.
 */
export interface NewTermDrawerProps {
  open: boolean;
  /** Existing term names — the `broader` picker and the client-side dup check. */
  existingTerms: readonly string[];
  saving: boolean;
  onClose: () => void;
  onSave: (input: NewTerm) => void;
}

export function NewTermDrawer({
  open,
  existingTerms,
  saving,
  onClose,
  onSave,
}: Readonly<NewTermDrawerProps>) {
  const [term, setTerm] = useState("");
  const [definition, setDefinition] = useState("");
  const [aka, setAka] = useState("");
  const [broader, setBroader] = useState("");
  const [errors, setErrors] = useState<{ term?: string; definition?: string }>({});

  const save = () => {
    const trimmed = term.trim();
    const nextErrors: { term?: string; definition?: string } = {};
    if (trimmed === "") nextErrors.term = "Give the term a name.";
    else if (existingTerms.some((t) => t.toLowerCase() === trimmed.toLowerCase()))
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
      narrower: [],
      related: [],
      entities: [],
    });
  };

  // Closed drawer renders nothing — its option lists would otherwise duplicate
  // term names in the DOM (native <dialog> keeps children mounted when closed).
  if (!open) return null;

  return (
    <Drawer
      open={open}
      title="New term"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={save} disabled={saving}>
            {saving ? "Creating…" : "Create term"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <TextInput
          label="Term *"
          placeholder="e.g. Batch brew"
          value={term}
          error={errors.term}
          onChange={(event) => {
            setTerm(event.target.value);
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
          {existingTerms.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
        <p className="m-0 text-sm text-text-subtle">
          New terms land <b>unconfirmed</b> until a steward signs off. Link entities and
          related terms afterwards from the term drawer or the Explore canvas.
        </p>
      </div>
    </Drawer>
  );
}
