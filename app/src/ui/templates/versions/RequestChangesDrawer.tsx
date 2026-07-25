"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { Drawer } from "@ui/organisms/feedback/Drawer";

/**
 * RequestChangesDrawer — a reviewer sends the proposal owner a note saying what
 * needs updating before this can merge. Nothing is staged on the graph here;
 * the note goes back to the owner (`onSubmit`, container-faked). Optionally
 * pin the note to one changed entity so the owner knows exactly what to fix.
 */
export interface RequestChangesDrawerProps {
  open: boolean;
  proposalName: string;
  ownerName: string;
  /** Entities already on the proposal — the note can target one of them. */
  targets: readonly string[];
  onClose: () => void;
  onSubmit: (note: string, target?: string) => void;
}

const WHOLE = "";

export function RequestChangesDrawer({
  open,
  proposalName,
  ownerName,
  targets,
  onClose,
  onSubmit,
}: Readonly<RequestChangesDrawerProps>) {
  const [note, setNote] = useState("");
  const [target, setTarget] = useState(WHOLE);
  const [error, setError] = useState<string>();

  const close = () => {
    setNote("");
    setTarget(WHOLE);
    setError(undefined);
    onClose();
  };

  const submit = () => {
    if (note.trim() === "") {
      setError("Say what needs changing — this note is what the owner reads.");
      return;
    }
    onSubmit(note.trim(), target === WHOLE ? undefined : target);
    setNote("");
    setTarget(WHOLE);
    setError(undefined);
  };

  return (
    <Drawer
      open={open}
      title={`Request changes — ${proposalName}`}
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-warn/15 text-warn">
          <Icon name="shield" size={15} />
        </span>
      }
      onClose={close}
      footer={
        <>
          <Button variant="line" size="md" onClick={close}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={submit}>
            Send note
          </Button>
        </>
      }
    >
      <p className="m-0 mb-3.5 text-sm leading-relaxed text-text-muted">
        Sends {ownerName} a note about what to update before this proposal can merge.
        This doesn&apos;t change the model — it hands the proposal back for edits.
      </p>
      <TextArea
        label="What needs changing *"
        placeholder="e.g. The iced chai entity is missing a data classification — add one before this merges."
        value={note}
        error={error}
        helperText="Plain language — the same register as the changelog notes."
        rows={5}
        onChange={(event) => {
          setNote(event.target.value);
        }}
        className="mb-3.5"
      />
      <Select
        label="About (optional)"
        value={target}
        helperText="Pin the note to one entity, or leave it about the whole proposal."
        onChange={(event) => {
          setTarget(event.target.value);
        }}
      >
        <option value={WHOLE}>The whole proposal</option>
        {targets.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </Select>
    </Drawer>
  );
}
