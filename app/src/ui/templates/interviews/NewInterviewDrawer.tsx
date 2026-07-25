"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Tooltip } from "@ui/atoms/Tooltip";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import { GOALS, TECHNIQUES } from "./interviewsData";
import type { InterviewGoal } from "./interviewsData";

/**
 * NewInterviewDrawer — the mock's new-interview modal as a Drawer: topic,
 * elicitation goal (auto-suggesting technique chips with explainer tooltips),
 * SME multi-select and validation. The technique matching is the point: the
 * requester picks the *goal*, the system picks the method.
 */
export interface NewInterviewDrawerProps {
  open: boolean;
  smeOptions: readonly string[];
  onClose: () => void;
  onSend: (topic: string, goal: InterviewGoal, smes: readonly string[]) => void;
}

const CHIP =
  "inline-flex items-center gap-1 rounded-full border border-border-strong bg-raised px-2.5 py-1 text-sm text-text-muted";

function TechniqueChips({ goal }: Readonly<{ goal: InterviewGoal }>) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {GOALS[goal].tech.map((t) => (
        <span key={t} className={CHIP}>
          {t}
          <Tooltip title={t} how={TECHNIQUES[t].how}>
            {TECHNIQUES[t].summary}
          </Tooltip>
        </span>
      ))}
      <span className={cx(CHIP, "text-text-subtle")}>
        + Teach-back close · always on
        <Tooltip title="Teach-back" how={TECHNIQUES["Teach-back"].how}>
          {TECHNIQUES["Teach-back"].summary}
        </Tooltip>
      </span>
    </div>
  );
}

export function NewInterviewDrawer({
  open,
  smeOptions,
  onClose,
  onSend,
}: Readonly<NewInterviewDrawerProps>) {
  const [topic, setTopic] = useState("");
  const [goal, setGoal] = useState<InterviewGoal>("process");
  const [smes, setSmes] = useState<ReadonlySet<string>>(new Set());
  const [showErrors, setShowErrors] = useState(false);

  const topicError =
    showErrors && topic.trim() === ""
      ? "A topic is required — it anchors the session and names the request."
      : undefined;
  const smesError = showErrors && smes.size === 0;

  const toggleSme = (name: string) => {
    setSmes((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const send = () => {
    if (topic.trim() === "" || smes.size === 0) {
      setShowErrors(true);
      return;
    }
    onSend(topic.trim(), goal, [...smes]);
    setTopic("");
    setSmes(new Set());
    setShowErrors(false);
  };

  return (
    <Drawer
      open={open}
      title="New interview request"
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
            Send request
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
          label="Goal"
          helperText="What you want out of the session — it picks the technique."
          value={goal}
          onChange={(e) => {
            setGoal(e.target.value as InterviewGoal);
          }}
        >
          {Object.entries(GOALS).map(([id, g]) => (
            <option key={id} value={id}>
              {g.label}
            </option>
          ))}
        </Select>
        <div>
          <div className="mb-1.5 text-sm font-medium text-text-muted">
            Suggested techniques
          </div>
          <TechniqueChips goal={goal} />
        </div>
        <fieldset className="m-0 border-none p-0">
          <legend className="mb-1.5 text-sm font-medium text-text-muted">
            Subject-matter experts
          </legend>
          <div className="flex flex-col gap-1 rounded-md border border-border-strong bg-raised p-2">
            {smeOptions.map((name) => (
              <label
                key={name}
                className="flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 text-md text-text hover:bg-hover"
              >
                <input
                  type="checkbox"
                  checked={smes.has(name)}
                  onChange={() => {
                    toggleSme(name);
                  }}
                  className="accent-[var(--color-accent)]"
                />
                {name}
              </label>
            ))}
          </div>
          {smesError && (
            <p className="mt-1.5 text-sm text-danger">
              Pick at least one SME — someone has to be interviewed.
            </p>
          )}
        </fieldset>
        <TextArea
          label="Note to the SMEs (optional)"
          placeholder="Anything they should know before starting…"
          rows={3}
        />
        <p className="m-0 text-sm leading-[1.55] text-text-subtle">
          The SMEs get a notification; the ~15-minute session opens when they start. Every
          claim keeps a link to the words it came from.
        </p>
      </div>
    </Drawer>
  );
}
