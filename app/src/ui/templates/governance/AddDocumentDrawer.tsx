"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";

/**
 * AddDocumentDrawer — wave-7 item 5: post-unification, governance documents
 * ARE wiki pages, so "Add document" opens wiki-page creation preset to
 * `type: policy-doc` (this drawer is the creation stub — the full WYSIWYG
 * editor lives in the Wiki area), with the secondary import path noted.
 */
export interface AddDocumentDrawerProps {
  open: boolean;
  /** Existing document categories, offered in the select. */
  categories: readonly string[];
  onClose: () => void;
  onCreate: (title: string, category: string) => void;
}

export function AddDocumentDrawer({
  open,
  categories,
  onClose,
  onCreate,
}: Readonly<AddDocumentDrawerProps>) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(categories[0] ?? "Policy");
  const [body, setBody] = useState("");
  const [titleError, setTitleError] = useState<string>();

  const create = () => {
    if (title.trim() === "") {
      setTitleError("Name the document — it titles the wiki page and the policy graph.");
      return;
    }
    onCreate(title.trim(), category);
    setTitle("");
    setBody("");
    setTitleError(undefined);
  };

  return (
    <Drawer
      open={open}
      title="Add document — new policy page"
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-kind-policy/20 text-kind-policy">
          <Icon name="scroll" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={create}>
            Create page
          </Button>
        </>
      }
    >
      <p className="m-0 mb-3.5 text-sm leading-relaxed text-text-muted">
        Governance documents are typed wiki pages (
        <span className="font-mono text-xs">type: policy-doc</span>) — one substrate, two
        surfaces. This creates the page; once saved, Weave extracts the governing
        statements (MUST / SHOULD / MAY) for review on the Statements tab.
      </p>
      <TextInput
        label="Document title *"
        placeholder="e.g. Workplace Safety Policy v1"
        value={title}
        error={titleError}
        onChange={(event) => {
          setTitle(event.target.value);
          if (titleError !== undefined && event.target.value.trim() !== "")
            setTitleError(undefined);
        }}
        className="mb-3.5"
      />
      <Select
        label="Category"
        value={category}
        onChange={(event) => {
          setCategory(event.target.value);
        }}
        className="mb-3.5"
      >
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        <option value="Other">Other</option>
      </Select>
      <TextArea
        label="Policy text"
        placeholder="Write or paste the policy text here — headings and lists survive the round-trip to markdown. The full WYSIWYG editor opens in the Wiki area."
        value={body}
        rows={6}
        onChange={(event) => {
          setBody(event.target.value);
        }}
      />
      <p className="mb-0 mt-3.5 rounded-md border border-dashed border-border px-3 py-2 text-sm text-text-subtle">
        Or drop a file on <b className="font-semibold text-text">Import</b> to extract it —
        the staged statements land on the same review path.
      </p>
    </Drawer>
  );
}
