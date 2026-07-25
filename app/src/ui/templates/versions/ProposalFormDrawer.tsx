"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";

/**
 * ProposalFormDrawer — "Start a change proposal" as a right-hand aside (the
 * wave-7 form-pattern directive: forms are drawers, not modals). Name is
 * required with an inline validation error; intent is recorded as the
 * branch's prov:hadPlan.
 */
export interface ProposalFormDrawerProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, intent: string) => void;
}

export function ProposalFormDrawer({
  open,
  onClose,
  onCreate,
}: Readonly<ProposalFormDrawerProps>) {
  const [name, setName] = useState("");
  const [intent, setIntent] = useState("");
  const [nameError, setNameError] = useState<string>();

  const create = () => {
    if (name.trim() === "") {
      setNameError("Give the proposal a name — it labels the branch and the review.");
      return;
    }
    onCreate(name.trim(), intent.trim());
    setName("");
    setIntent("");
    setNameError(undefined);
  };

  return (
    <Drawer
      open={open}
      title="Start a change proposal"
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="git" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={create}>
            Create proposal
          </Button>
        </>
      }
    >
      <p className="m-0 mb-3.5 text-sm leading-relaxed text-text-muted">
        A branch of the model. Edit freely on it — nothing touches the draft until the
        proposal is reviewed and merged.
      </p>
      <TextInput
        label="Proposal name *"
        placeholder="e.g. Summer menu 2027"
        value={name}
        error={nameError}
        onChange={(event) => {
          setName(event.target.value);
          if (nameError !== undefined && event.target.value.trim() !== "")
            setNameError(undefined);
        }}
        className="mb-3.5"
      />
      <TextArea
        label="Intent"
        placeholder="What this proposal sets out to change, in a sentence or two."
        helperText="Shown to reviewers and recorded as the branch's prov:hadPlan."
        value={intent}
        onChange={(event) => {
          setIntent(event.target.value);
        }}
      />
    </Drawer>
  );
}
