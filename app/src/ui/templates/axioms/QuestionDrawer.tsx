"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { TextArea } from "@ui/atoms/TextArea";
import { TextInput } from "@ui/atoms/TextInput";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import type {
  NewCompetencyQuestion,
  UpdateCompetencyQuestion,
} from "@/lib/schemas/competency";

/**
 * QuestionDrawer — hand-authoring a competency question (§19.6 G2 addition:
 * questions are editable, not just seeded). Mirrors StatementDrawer's form
 * pattern. There is no answer box here: a competency question is answered by
 * running its SPARQL against the model, never by typing a value at it.
 */
export interface QuestionDrawerSeed {
  id: string;
  question: string;
  sparql: string;
  expectKind: NewCompetencyQuestion["expectKind"];
  expectValue: string;
  source: string | null;
  enabled: boolean;
}

export interface QuestionDrawerProps {
  open: boolean;
  /** Editing seed — null = blank "New question". */
  seed: QuestionDrawerSeed | null;
  onClose: () => void;
  onCreate: (form: NewCompetencyQuestion) => void;
  onSave: (id: string, patch: UpdateCompetencyQuestion) => void;
}

const EXPECT_KINDS: readonly NewCompetencyQuestion["expectKind"][] = ["ask", "rows_min"];

function blank(): Omit<QuestionDrawerSeed, "id"> {
  return {
    question: "",
    sparql: "",
    expectKind: "ask",
    expectValue: "true",
    source: null,
    enabled: true,
  };
}

/** Clears a field's error the moment its value stops being blank — split out
 *  so the two text inputs don't each add a branch to the drawer's own
 *  complexity count. */
function clearingChange(
  setValue: (v: string) => void,
  error: string | undefined,
  setError: (e: string | undefined) => void,
) {
  return (event: { target: { value: string } }) => {
    setValue(event.target.value);
    if (error !== undefined && event.target.value.trim() !== "") setError(undefined);
  };
}

interface FormState {
  question: string;
  sparql: string;
  expectKind: NewCompetencyQuestion["expectKind"];
  expectValue: string;
  source: string;
}

/** Re-seeds the form the render after `seed` changes (a new prop identity —
 *  open for a different row, or reset to blank). Its own hook so the
 *  branch doesn't count against the drawer component's own complexity. */
function useSeedSync(
  seed: QuestionDrawerSeed | null,
  setForm: (f: FormState) => void,
  clearErrors: () => void,
): void {
  const [prevSeed, setPrevSeed] = useState<QuestionDrawerSeed | null | undefined>(
    undefined,
  );
  if (prevSeed === seed) return;
  setPrevSeed(seed);
  const next = seed ?? { id: "", ...blank() };
  setForm({
    question: next.question,
    sparql: next.sparql,
    expectKind: next.expectKind,
    expectValue: next.expectValue,
    source: next.source ?? "",
  });
  clearErrors();
}

/** Both required-field checks in one place, so `submit` itself only branches
 *  once on whether either came back non-null. */
function validate(form: FormState): { questionError?: string; sparqlError?: string } {
  if (form.question.trim() === "")
    return {
      questionError: "Ask the question in plain English — it's what the tab shows.",
    };
  if (form.sparql.trim() === "")
    return { sparqlError: "A competency question runs a SPARQL ASK or SELECT." };
  return {};
}

export function QuestionDrawer({
  open,
  seed,
  onClose,
  onCreate,
  onSave,
}: Readonly<QuestionDrawerProps>) {
  const [form, setForm] = useState<FormState>({ ...blank(), source: "" });
  const [questionError, setQuestionError] = useState<string>();
  const [sparqlError, setSparqlError] = useState<string>();

  useSeedSync(seed, setForm, () => {
    setQuestionError(undefined);
    setSparqlError(undefined);
  });

  const submit = () => {
    const errors = validate(form);
    setQuestionError(errors.questionError);
    setSparqlError(errors.sparqlError);
    if (errors.questionError !== undefined || errors.sparqlError !== undefined) return;
    const shared = {
      question: form.question.trim(),
      sparql: form.sparql.trim(),
      expectKind: form.expectKind,
      expectValue: form.expectValue.trim(),
      source: form.source.trim() === "" ? null : form.source.trim(),
    };
    if (seed === null) onCreate(shared);
    else onSave(seed.id, { ...shared, enabled: seed.enabled });
  };

  return (
    <Drawer
      open={open}
      title={seed === null ? "New question" : "Edit question"}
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
            {seed === null ? "Add question" : "Save question"}
          </Button>
        </>
      }
    >
      <p className="m-0 mb-3.5 text-sm leading-relaxed text-text-muted">
        A saved SPARQL ASK/SELECT plus what it should find. A question naming a term the
        model has no word for yet saves anyway, flagged inert — it starts working the day
        that term exists.
      </p>
      <TextInput
        label="Question *"
        placeholder="e.g. Is PCI-DSS compliance modelled as a constraint?"
        value={form.question}
        error={questionError}
        onChange={clearingChange(
          (question) => {
            setForm({ ...form, question });
          },
          questionError,
          setQuestionError,
        )}
        className="mb-3.5"
      />
      <TextArea
        label="SPARQL *"
        placeholder="ASK { GRAPH <urn:weave:graph:main> { ... } }"
        value={form.sparql}
        error={sparqlError}
        onChange={clearingChange(
          (sparql) => {
            setForm({ ...form, sparql });
          },
          sparqlError,
          setSparqlError,
        )}
        className="mb-3.5 font-mono"
      />
      <div className="mb-3.5 flex gap-3">
        <Select
          label="Expects"
          value={form.expectKind}
          onChange={(event) => {
            setForm({
              ...form,
              expectKind: event.target.value as NewCompetencyQuestion["expectKind"],
            });
          }}
          className="w-[160px]"
        >
          {EXPECT_KINDS.map((k) => (
            <option key={k} value={k}>
              {k === "ask" ? "ASK boolean" : "min row count"}
            </option>
          ))}
        </Select>
        <TextInput
          label={form.expectKind === "ask" ? "Expected (true/false)" : "Minimum rows"}
          value={form.expectValue}
          onChange={(event) => {
            setForm({ ...form, expectValue: event.target.value });
          }}
          className="w-[140px]"
        />
        <TextInput
          label="Source (optional)"
          placeholder="e.g. Data Governance Policy v2"
          value={form.source}
          onChange={(event) => {
            setForm({ ...form, source: event.target.value });
          }}
          className="flex-1"
        />
      </div>
    </Drawer>
  );
}
