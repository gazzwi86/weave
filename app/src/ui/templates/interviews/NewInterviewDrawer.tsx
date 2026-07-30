"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { TextInput } from "@ui/atoms/TextInput";
import { Icon } from "@ui/atoms/Icon";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import {
  EXPERIMENTAL_TECHNIQUES,
  TECHNIQUES,
  type Technique,
} from "@/lib/schemas/interviews";

/** Display label for each technique enum value (schema stays kebab-case). */
const TECHNIQUE_LABEL: Record<Technique, string> = {
  laddering: "Laddering",
  "teach-back": "Teach-back",
  "critical-incident": "Critical incident",
  "card-sort": "Card sort",
  walkthrough: "Walkthrough",
};

/**
 * NewInterviewDrawer — collects the `NewSessionSchema` body \{topic, technique,
 * subject\} and hands it to the container, which POSTs
 * `/api/v1/interviews/sessions` directly (.notes-interviews.md §6: no
 * `interview_request` row involved). Experimental techniques (untuned prompts)
 * are labelled as such, not hidden.
 */
export interface NewInterviewDrawerProps {
  open: boolean;
  smeOptions: readonly string[];
  onClose: () => void;
  onSend: (topic: string, technique: Technique, subject: string) => void;
}

export function NewInterviewDrawer({
  open,
  smeOptions,
  onClose,
  onSend,
}: Readonly<NewInterviewDrawerProps>) {
  const [topic, setTopic] = useState("");
  const [technique, setTechnique] = useState<Technique>(TECHNIQUES[0]);
  const [subject, setSubject] = useState(smeOptions[0] ?? "");
  const [showErrors, setShowErrors] = useState(false);

  const topicError =
    showErrors && topic.trim() === ""
      ? "A topic is required — it anchors the session."
      : undefined;
  const subjectError =
    showErrors && subject.trim() === "" ? "Pick who is being interviewed." : undefined;

  const send = () => {
    if (topic.trim() === "" || subject.trim() === "") {
      setShowErrors(true);
      return;
    }
    onSend(topic.trim(), technique, subject.trim());
    setTopic("");
    setShowErrors(false);
  };

  return (
    <Drawer
      open={open}
      title="New interview"
      size="lg"
      icon={
        <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="msg" size={14} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={send}>
            Start interview
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        <TextInput
          label="Topic"
          placeholder="e.g. Kitchen prep — how it really runs"
          value={topic}
          error={topicError}
          onChange={(e) => {
            setTopic(e.target.value);
          }}
        />
        <Select
          label="Technique"
          helperText="The elicitation method the AI interviewer follows."
          value={technique}
          onChange={(e) => {
            setTechnique(e.target.value as Technique);
          }}
        >
          {TECHNIQUES.map((t) => (
            <option key={t} value={t}>
              {TECHNIQUE_LABEL[t]}
              {EXPERIMENTAL_TECHNIQUES.has(t) ? " (experimental)" : ""}
            </option>
          ))}
        </Select>
        {EXPERIMENTAL_TECHNIQUES.has(technique) && (
          <p className="m-0 text-sm text-warn">
            Experimental: this technique&apos;s prompts are untuned — expect rougher
            probes.
          </p>
        )}
        {smeOptions.length > 0 ? (
          <Select
            label="Subject"
            helperText="Who is being interviewed."
            value={subject}
            error={subjectError}
            onChange={(e) => {
              setSubject(e.target.value);
            }}
          >
            {smeOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        ) : (
          <TextInput
            label="Subject"
            placeholder="Who is being interviewed"
            value={subject}
            error={subjectError}
            onChange={(e) => {
              setSubject(e.target.value);
            }}
          />
        )}
        <p className="m-0 text-sm leading-[1.55] text-text-subtle">
          You chat with the AI interviewer directly — a text session, right here. Every
          claim keeps a link to the words it came from.
        </p>
      </div>
    </Drawer>
  );
}
