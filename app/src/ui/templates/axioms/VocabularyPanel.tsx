"use client";

/**
 * VocabularyPanel — the Vocabulary tab (Phase 3b task 3,
 * axioms-and-reasoner.md §19.6). OWL axioms rendered as sentences, grouped
 * by type with a count per group. Self-fetching (like AgentPermissionsCard):
 * AxiomsTemplate/AxiomsTabPanels only thread `statements`/`checks` down, so
 * this owns its own fetch + stage round-trip, same as every sibling panel
 * that isn't in that prop list.
 *
 * Editable — add, edit, delete — every edit is an ordinary proposal
 * (`useCanvasDrafts().stageChange`), same grammar as any other fact. What
 * can't be enforced saves anyway, flagged inert: it never runs, and the
 * badge clears itself the day the missing term appears.
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { Pill } from "@ui/atoms/Pill";
import { Select } from "@ui/atoms/select/Select";
import { TextInput } from "@ui/atoms/TextInput";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import { useCanvasDrafts } from "@/app/(workspace)/useCanvasDrafts";
import { useGates } from "@/app/(workspace)/useGates";
import { api } from "@/lib/api/client";
import type { VocabularyResponse } from "@/lib/schemas/vocabulary";

import {
  axiomInert,
  groupVocab,
  isEnforceable,
  vocabDeleteChange,
  vocabSentence,
  vocabToChange,
  verdictForForm,
  verdictMessage,
  type VocabAxiomType,
  type VocabResolutionSets,
  type VocabularyAxiom,
} from "./vocabularyDerive";

const AXIOM_TYPES: readonly { id: VocabAxiomType; label: string }[] = [
  { id: "disjointWith", label: "Disjoint classes" },
  { id: "inverseOf", label: "Inverse properties" },
  { id: "functionalProperty", label: "Functional property" },
  { id: "subClassOf", label: "Subclass" },
  { id: "equivalentClass", label: "Equivalent classes" },
];

/**
 * Plain-English gloss + a concrete Bellbird Coffee example for each jargon
 * button (council remediation T10, finding 3: "disjoint classes", "inverse
 * property" etc. were bare labels with no definition anywhere on screen).
 * Rendered under every button, not behind a hover-only tooltip — the
 * novice reading the screen never has to already know the term.
 */
const AXIOM_GLOSS: Readonly<Record<VocabAxiomType, string>> = {
  disjointWith:
    "Nothing in the model can be both at once. Example: a Barista and a Domain are disjoint — a role is never a domain.",
  inverseOf:
    "Two properties naming the same link from opposite ends. Example: Bellbird Coffee owns Square POS, so Square POS is owned by Bellbird Coffee — owns and owned by are inverses.",
  functionalProperty:
    "A property that can only point to one thing at a time. Example: each Order has exactly one Table, so table is a functional property.",
  subClassOf:
    "Every member of the first is automatically a member of the second. Example: every Barista is an Employee.",
  equivalentClass:
    "Two class names for exactly the same members. Example: marking Barista and Coffee Server equivalent means every Barista counts as a Coffee Server, and back again.",
};

const TERM_LABEL: Readonly<Record<VocabAxiomType, [string, string]>> = {
  disjointWith: ["Class A", "Class B"],
  inverseOf: ["Property", "Its inverse"],
  functionalProperty: ["Property", ""],
  subClassOf: ["Subclass", "Superclass"],
  equivalentClass: ["Class A", "Class B"],
};

interface DrawerSeed {
  existing: VocabularyAxiom | null;
  type: VocabAxiomType;
  termA: string;
  termB: string;
}

function seedFromAxiom(a: VocabularyAxiom): DrawerSeed {
  return { existing: a, type: a.type, termA: a.sLabel, termB: a.oLabel ?? "" };
}

function blankSeed(type: VocabAxiomType): DrawerSeed {
  return { existing: null, type, termA: "", termB: "" };
}

interface AxiomRowProps {
  axiom: VocabularyAxiom;
  resolution: VocabResolutionSets;
  gateProps: ReturnType<typeof gated>;
  onEdit: () => void;
  onDelete: () => void;
}

function VocabAxiomRow({
  axiom,
  resolution,
  gateProps,
  onEdit,
  onDelete,
}: Readonly<AxiomRowProps>) {
  const inert = axiomInert(axiom, resolution);
  return (
    <li className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 last:border-b-0">
      <div className="min-w-0">
        <p className="m-0 truncate text-sm text-text">{vocabSentence(axiom)}</p>
        <p className="m-0 text-2xs text-text-subtle">
          catches {axiom.catches}
          {inert && (
            <>
              {" · "}
              <Pill title="A term this axiom names isn't in the model yet — it never runs until it exists.">
                inert
              </Pill>
            </>
          )}
        </p>
      </div>
      <div className="flex shrink-0 gap-1">
        <Button variant="line" size="sm" {...gateProps} onClick={onEdit}>
          <Icon name="tag" size={13} />
        </Button>
        <Button variant="line" size="sm" {...gateProps} onClick={onDelete}>
          <Icon name="x" size={13} />
        </Button>
      </div>
    </li>
  );
}

interface EditDrawerProps {
  seed: DrawerSeed | null;
  enforceable: boolean;
  message: string | null;
  onChange: (seed: DrawerSeed) => void;
  onClose: () => void;
  onSave: () => void;
}

function VocabEditDrawer({
  seed,
  enforceable,
  message,
  onChange,
  onClose,
  onSave,
}: Readonly<EditDrawerProps>) {
  return (
    <Drawer
      open={seed !== null}
      title={seed?.existing === null ? "New vocabulary axiom" : "Edit vocabulary axiom"}
      size="md"
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-kind-policy/20 text-kind-policy">
          <Icon name="tag" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="gradient"
            size="md"
            disabled={seed === null || seed.termA.trim() === ""}
            onClick={onSave}
          >
            {seed?.existing === null ? "Add" : "Save"}
          </Button>
        </>
      }
    >
      {seed !== null && (
        <>
          <Select
            label="Axiom type"
            value={seed.type}
            disabled={seed.existing !== null}
            onChange={(e) => {
              onChange({ ...seed, type: e.target.value as VocabAxiomType });
            }}
            className="mb-3.5"
          >
            {AXIOM_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
          <TextInput
            label={TERM_LABEL[seed.type][0]}
            value={seed.termA}
            onChange={(e) => {
              onChange({ ...seed, termA: e.target.value });
            }}
            className="mb-3.5"
          />
          {seed.type !== "functionalProperty" && (
            <TextInput
              label={TERM_LABEL[seed.type][1]}
              value={seed.termB}
              onChange={(e) => {
                onChange({ ...seed, termB: e.target.value });
              }}
              className="mb-3.5"
            />
          )}
          <p
            className="m-0 text-sm"
            style={{
              color: enforceable ? "var(--color-success)" : "var(--color-warn)",
            }}
          >
            {enforceable
              ? "Enforceable — every term named here exists in the model."
              : (message ?? "Type a term to check it.")}
          </p>
        </>
      )}
    </Drawer>
  );
}

interface DeleteDrawerProps {
  deleting: VocabularyAxiom | null;
  onClose: () => void;
  onConfirm: () => void;
}

function VocabDeleteDrawer({
  deleting,
  onClose,
  onConfirm,
}: Readonly<DeleteDrawerProps>) {
  return (
    <Drawer
      open={deleting !== null}
      title="Remove vocabulary axiom"
      size="md"
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={onConfirm}>
            Remove
          </Button>
        </>
      }
    >
      {deleting !== null && (
        <p className="m-0 text-sm text-text-muted">
          Remove &ldquo;{vocabSentence(deleting)}&rdquo;? This stages a proposal — a
          Steward reviews it on Versions.
        </p>
      )}
    </Drawer>
  );
}

export function VocabularyPanel() {
  const { toast } = useToast();
  const gates = useGates();
  const { stageChange } = useCanvasDrafts();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["axioms-vocabulary"],
    queryFn: () => api<VocabularyResponse>("/api/v1/axioms/vocabulary"),
  });
  const axioms = query.data?.data.axioms ?? [];
  const resolution: VocabResolutionSets = useMemo(
    () => query.data?.data.resolution ?? { types: [], properties: [], entities: [] },
    [query.data],
  );
  const groups = groupVocab(axioms);

  const [seed, setSeed] = useState<DrawerSeed | null>(null);
  const [deleting, setDeleting] = useState<VocabularyAxiom | null>(null);

  const reason = gates.stage;
  const noteId = "vocab-panel-note";

  const verdicts = useMemo(() => {
    if (seed === null) return [];
    return verdictForForm(
      {
        type: seed.type,
        sIri: seed.termA,
        oIri: seed.type === "functionalProperty" ? null : seed.termB,
      },
      resolution,
    );
  }, [seed, resolution]);
  const enforceable = seed !== null && isEnforceable(verdicts);
  const message = verdictMessage(verdicts);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["axioms-vocabulary"] });

  const save = async () => {
    if (seed === null || seed.termA.trim() === "") return;
    try {
      const change = vocabToChange(
        {
          type: seed.type,
          sIri: seed.termA.trim(),
          oIri: seed.type === "functionalProperty" ? null : seed.termB.trim(),
          sLabel: seed.termA.trim(),
          oLabel: seed.type === "functionalProperty" ? null : seed.termB.trim(),
        },
        seed.existing,
      );
      await stageChange(change);
      await invalidate();
      setSeed(null);
      toast(
        "success",
        enforceable
          ? "Vocabulary staged — a Steward reviews it on Versions."
          : "Vocabulary staged, flagged inert — it names a term the model doesn't have yet.",
      );
    } catch {
      toast("error", "Couldn't stage the vocabulary change.");
    }
  };

  const confirmDelete = async () => {
    if (deleting === null) return;
    try {
      await stageChange(vocabDeleteChange(deleting));
      await invalidate();
      setDeleting(null);
      toast("success", "Removal staged — a Steward reviews it on Versions.");
    } catch {
      toast("error", "Couldn't stage the removal.");
    }
  };

  return (
    <div>
      <p className="m-0 mb-3.5 text-sm leading-relaxed text-text-muted">
        OWL axioms, one sentence per group member — disjoint classes, inverse and
        functional properties, subclasses, equivalent classes. An axiom is an ordinary
        fact: every edit stages a proposal like any other change. A sentence naming a term
        the model doesn&rsquo;t have yet still saves, marked <Pill>inert</Pill> — it never
        runs until that term exists.
      </p>
      <PermissionNote id={noteId} reason={reason} className="mb-3" />
      {groups.length === 0 && query.isSuccess ? (
        <EmptyState icon="book" title="No vocabulary axioms yet">
          Add a disjointness, inverse, or subclass rule below.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-3.5">
          {groups.map((group) => (
            <div
              key={group.type}
              className="overflow-hidden rounded-lg border border-border bg-surface"
            >
              <div className="flex items-center justify-between border-b border-border px-3 py-2">
                <h3 className="m-0 text-sm font-semibold text-text">
                  {group.label}
                  <span className="ml-1.5 font-mono text-2xs font-normal text-text-subtle">
                    ({group.items.length})
                  </span>
                </h3>
              </div>
              <ul className="m-0 list-none p-0">
                {group.items.map((axiom) => (
                  <VocabAxiomRow
                    key={`${axiom.type}:${axiom.sIri}:${axiom.oIri ?? ""}`}
                    axiom={axiom}
                    resolution={resolution}
                    gateProps={gated(reason, noteId)}
                    onEdit={() => {
                      setSeed(seedFromAxiom(axiom));
                    }}
                    onDelete={() => {
                      setDeleting(axiom);
                    }}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {AXIOM_TYPES.map((t) => (
          <div key={t.id} className="rounded-md border border-border-soft p-2">
            <Button
              variant="ghost"
              size="sm"
              {...gated(reason, noteId)}
              onClick={() => {
                setSeed(blankSeed(t.id));
              }}
            >
              + {t.label}
            </Button>
            <p className="m-0 mt-1 text-2xs leading-relaxed text-text-subtle">
              {AXIOM_GLOSS[t.id]}
            </p>
          </div>
        ))}
      </div>

      <VocabEditDrawer
        seed={seed}
        enforceable={enforceable}
        message={message}
        onChange={setSeed}
        onClose={() => {
          setSeed(null);
        }}
        onSave={() => void save()}
      />

      <VocabDeleteDrawer
        deleting={deleting}
        onClose={() => {
          setDeleting(null);
        }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
