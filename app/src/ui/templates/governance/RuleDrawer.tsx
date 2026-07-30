"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import {
  CONSTRAINT_LABELS,
  shaclPreview,
  type ConstraintType,
  type KindOptionGroup,
  type RuleForm,
} from "./governanceDerive";

/**
 * RuleDrawer — SHACL rule authoring (Q5=C): describe the rule in plain
 * language, let the AI draft the structured form, adjust it with humanised
 * stratum-grouped target pickers (wave-7 item 2 — plain label first, mono IRI
 * as the hint), and watch the live SHACL preview. The sh:message is required —
 * committing without one shows the validation error state.
 */
export interface RuleDrawerSeed {
  name: string;
  targetKindId?: string;
  path: string;
  severity: RuleForm["severity"];
  message: string;
}

export interface RuleDrawerProps {
  open: boolean;
  /** Editing/compiling seed — null = blank "New rule". */
  seed: RuleDrawerSeed | null;
  kindGroups: readonly KindOptionGroup[];
  onClose: () => void;
  onCommit: (form: RuleForm) => void;
}

const SEVERITIES: readonly RuleForm["severity"][] = ["Violation", "Warning", "Info"];

/** "AI" reads the prose and fills the form plausibly (canned heuristic). */
export function draftFromProse(nl: string): Partial<RuleDrawerSeed> {
  if (nl.toLowerCase().includes("classification"))
    return {
      name: "DatasetClassificationShape",
      targetKindId: "dataset",
      path: "dataClassification",
    };
  return {};
}

function labelOf(kindGroups: readonly KindOptionGroup[], kindId: string): string {
  for (const group of kindGroups)
    for (const kind of group.kinds) if (kind.id === kindId) return kind.label;
  return "Dataset";
}

function iriOf(kindGroups: readonly KindOptionGroup[], kindId: string): string {
  for (const group of kindGroups)
    for (const kind of group.kinds) if (kind.id === kindId) return kind.iri;
  return "bellbird:Dataset";
}

interface SeedState {
  formVisible: boolean;
  name: string;
  targetKind: string;
  path: string;
  severity: RuleForm["severity"];
  message: string;
}

/** Initial field state for a drawer seed (blank drawer when null). */
function seedState(seed: RuleDrawerSeed | null, firstKind: string): SeedState {
  if (seed === null)
    return {
      formVisible: false,
      name: "",
      targetKind: firstKind,
      path: "dataClassification",
      severity: "Violation",
      message: "",
    };
  return {
    formVisible: true,
    name: seed.name,
    targetKind: seed.targetKindId ?? firstKind,
    path: seed.path,
    severity: seed.severity,
    message: seed.message,
  };
}

export function RuleDrawer({
  open,
  seed,
  kindGroups,
  onClose,
  onCommit,
}: Readonly<RuleDrawerProps>) {
  const firstKind = kindGroups[0]?.kinds[0]?.id ?? "dataset";
  const [nl, setNl] = useState(
    "Every dataset and field must carry a data classification.",
  );
  const [formVisible, setFormVisible] = useState(false);
  const [name, setName] = useState("");
  const [targetKind, setTargetKind] = useState<string>(firstKind);
  const [path, setPath] = useState("dataClassification");
  const [constraintType, setConstraintType] = useState<ConstraintType>("required");
  const [severity, setSeverity] = useState<RuleForm["severity"]>("Violation");
  const [message, setMessage] = useState("");
  const [messageError, setMessageError] = useState<string>();

  // Seed changes (edit / compile-from-statement) reset the form —
  // adjust-state-during-render, keyed on the seed's identity.
  const [prevSeed, setPrevSeed] = useState<RuleDrawerSeed | null>(null);
  if (prevSeed !== seed) {
    setPrevSeed(seed);
    const next = seedState(seed, firstKind);
    setFormVisible(next.formVisible);
    setName(next.name);
    setTargetKind(next.targetKind);
    setPath(next.path);
    setSeverity(next.severity);
    setMessage(next.message);
    setMessageError(undefined);
    if (seed !== null && seed.message !== "") setNl(seed.message);
  }

  const form: RuleForm = {
    name,
    targetLabel: labelOf(kindGroups, targetKind),
    path,
    constraintType,
    severity,
    message,
  };

  const draft = () => {
    setFormVisible(true);
    const guess = draftFromProse(nl);
    if (guess.name !== undefined) setName(guess.name);
    if (guess.targetKindId !== undefined) setTargetKind(guess.targetKindId);
    if (guess.path !== undefined) setPath(guess.path);
    if (message === "") setMessage(nl);
  };

  const commit = () => {
    if (!formVisible) {
      draft();
      return;
    }
    if (message.trim() === "") {
      setMessageError(
        "A plain-English message is required — it's shown verbatim on every result (sh:message).",
      );
      return;
    }
    setMessageError(undefined);
    onCommit(form);
  };

  return (
    <Drawer
      open={open}
      title={seed === null ? "New rule" : `Edit shape — ${seed.name}`}
      size="lg"
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="shield" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={commit}>
            {formVisible ? "Commit rule" : "Draft with AI"}
          </Button>
        </>
      }
    >
      <div className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-raised px-3 py-2.5">
        <span aria-hidden className="mt-1 flex-none text-accent">
          <Icon name="sparkles" size={15} />
        </span>
        <textarea
          aria-label="Describe the rule in plain language"
          value={nl}
          onChange={(event) => {
            setNl(event.target.value);
          }}
          placeholder="Describe the rule in plain language — “every dataset must carry a data classification”"
          className="min-h-[54px] flex-1 resize-y border-none bg-transparent text-md text-text outline-none placeholder:text-text-subtle"
        />
        <Button onClick={draft}>
          <Icon name="zap" size={12} />
          Draft
        </Button>
      </div>
      {formVisible && (
        <div>
          <TextInput
            label="Shape name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            className="mb-3.5 font-mono"
          />
          <div className="mb-3.5 flex gap-3">
            <Select
              label="Applies to"
              value={targetKind}
              helperText={`Every entity of this type is checked · ${iriOf(kindGroups, targetKind)}`}
              onChange={(event) => {
                setTargetKind(event.target.value);
              }}
              className="flex-1"
            >
              {kindGroups.map((group) => (
                <optgroup key={group.stratum} label={group.stratum}>
                  {group.kinds.map((kind) => (
                    <option key={kind.id} value={kind.id}>
                      {kind.text}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
            <TextInput
              label="Property path"
              value={path}
              onChange={(event) => {
                setPath(event.target.value);
              }}
              className="w-[170px] font-mono"
            />
          </div>
          <div className="mb-1 flex gap-3">
            <Select
              label="Constraint type"
              value={constraintType}
              onChange={(event) => {
                setConstraintType(event.target.value as ConstraintType);
              }}
              className="flex-1"
            >
              {Object.entries(CONSTRAINT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <Select
              label="Severity"
              value={severity}
              onChange={(event) => {
                setSeverity(event.target.value as RuleForm["severity"]);
              }}
              className="w-[130px]"
            >
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </div>
          <p className="m-0 mb-3.5 text-xs leading-relaxed text-text-subtle">
            <b className="font-semibold text-danger">Violation</b> blocks the write at
            save · <b className="font-semibold text-warn">Warning</b> / Info only report
            to the health dashboard.
          </p>
          <TextArea
            label="Message *"
            placeholder="Shown verbatim on every violation (sh:message)."
            value={message}
            error={messageError}
            onChange={(event) => {
              setMessage(event.target.value);
              if (messageError !== undefined && event.target.value.trim() !== "")
                setMessageError(undefined);
            }}
            className="mb-3.5"
          />
          <span className="mb-1.5 block text-sm font-semibold text-text-muted">
            Generated SHACL
          </span>
          <pre className="m-0 overflow-x-auto rounded-lg border border-border bg-overlay px-3 py-2.5 font-mono text-xs leading-[1.7] text-[#9fd8e8]">
            {shaclPreview(form)}
          </pre>
        </div>
      )}
    </Drawer>
  );
}
