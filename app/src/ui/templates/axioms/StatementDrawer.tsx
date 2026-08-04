"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import type { NewStatement, StatementPatch } from "@/lib/schemas/governance";

/**
 * StatementDrawer — hand-authoring a governing sentence (form-first, mirrors
 * CheckDrawer's convention: no AI required to create one). `seed` carries the
 * statement name when editing — the name is the store key, so it's read-only
 * once set. Source document and dictates link are optional.
 */
export interface StatementDrawerSeed {
  name: string;
  document: string;
  section: string;
  quote: string;
  rfc: NewStatement["rfc"];
}

export interface StatementDrawerProps {
  open: boolean;
  /** Editing seed — null = blank "New statement". */
  seed: StatementDrawerSeed | null;
  /** Existing document names, offered as the optional source. */
  documents: readonly string[];
  onClose: () => void;
  onCreate: (form: NewStatement) => void;
  onSave: (name: string, patch: StatementPatch) => void;
}

const RFCS: readonly NewStatement["rfc"][] = ["MUST", "SHOULD", "MAY"];

function blank(): Omit<StatementDrawerSeed, "name"> {
  return { document: "", section: "", quote: "", rfc: "MUST" };
}

export function StatementDrawer({
  open,
  seed,
  documents,
  onClose,
  onCreate,
  onSave,
}: Readonly<StatementDrawerProps>) {
  const [name, setName] = useState(seed?.name ?? "");
  const [document, setDocument] = useState(seed?.document ?? "");
  const [section, setSection] = useState(seed?.section ?? "");
  const [quote, setQuote] = useState(seed?.quote ?? "");
  const [rfc, setRfc] = useState<NewStatement["rfc"]>(seed?.rfc ?? "MUST");
  const [nameError, setNameError] = useState<string>();
  const [quoteError, setQuoteError] = useState<string>();

  const [prevSeed, setPrevSeed] = useState<StatementDrawerSeed | null | undefined>(
    undefined,
  );
  if (prevSeed !== seed) {
    setPrevSeed(seed);
    const next = seed ?? { name: "", ...blank() };
    setName(next.name);
    setDocument(next.document);
    setSection(next.section);
    setQuote(next.quote);
    setRfc(next.rfc);
    setNameError(undefined);
    setQuoteError(undefined);
  }

  const submit = () => {
    if (seed === null && name.trim() === "") {
      setNameError("Name the statement — it's the id used to link a rule to it.");
      return;
    }
    if (quote.trim() === "") {
      setQuoteError("Quote the governing sentence verbatim.");
      return;
    }
    setNameError(undefined);
    setQuoteError(undefined);
    if (seed === null) {
      onCreate({
        name: name.trim(),
        document: document.trim(),
        section: section.trim(),
        quote: quote.trim(),
        rfc,
      });
    } else {
      onSave(seed.name, {
        document: document.trim(),
        section: section.trim(),
        quote: quote.trim(),
        rfc,
      });
    }
  };

  return (
    <Drawer
      open={open}
      title={seed === null ? "New statement" : `Edit statement — ${seed.name}`}
      size="lg"
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-kind-policy/20 text-kind-policy">
          <Icon name="shield" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={submit}>
            {seed === null ? "Add statement" : "Save statement"}
          </Button>
        </>
      }
    >
      <p className="m-0 mb-3.5 text-sm leading-relaxed text-text-muted">
        A governing sentence, quoted verbatim from its source. MUST / SHOULD / MAY maps to
        Violation / Warning / Info once it&rsquo;s compiled to a rule.
      </p>
      <TextInput
        label="Statement name *"
        placeholder="e.g. Allergen availability"
        value={name}
        error={nameError}
        disabled={seed !== null}
        onChange={(event) => {
          setName(event.target.value);
          if (nameError !== undefined && event.target.value.trim() !== "")
            setNameError(undefined);
        }}
        className="mb-3.5"
      />
      <div className="mb-3.5 flex gap-3">
        <Select
          label="Source document (optional)"
          value={document}
          onChange={(event) => {
            setDocument(event.target.value);
          }}
          className="flex-1"
        >
          <option value="">None</option>
          {documents.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Select>
        <TextInput
          label="Section"
          placeholder="e.g. §3.4"
          value={section}
          onChange={(event) => {
            setSection(event.target.value);
          }}
          className="w-[130px]"
        />
        <Select
          label="RFC level"
          value={rfc}
          onChange={(event) => {
            setRfc(event.target.value as NewStatement["rfc"]);
          }}
          className="w-[130px]"
        >
          {RFCS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Select>
      </div>
      <TextArea
        label="Quote *"
        placeholder="The governing sentence, verbatim."
        value={quote}
        error={quoteError}
        onChange={(event) => {
          setQuote(event.target.value);
          if (quoteError !== undefined && event.target.value.trim() !== "")
            setQuoteError(undefined);
        }}
      />
    </Drawer>
  );
}
