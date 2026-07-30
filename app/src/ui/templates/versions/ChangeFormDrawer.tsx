"use client";

import { useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { TextInput } from "@ui/atoms/TextInput";
import { cx } from "@ui/atoms/cx";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import type { NewChange } from "@/lib/schemas/proposals";

/**
 * ChangeFormDrawer — stage one change on the proposal branch. Rebuilt for
 * legibility (T1b): the change type is picked in plain language ("Add an
 * entity", "Modify…", "Remove…", "Add a relationship"), each with a one-line
 * explanation, and the form makes clear this is a draft edit — it lands on the
 * proposal for review and does NOT publish. Relationships get their own
 * from/to fields so "connect two things" isn't shoehorned into an entity form.
 *
 * Everything still submits through the frozen `NewChange` grammar
 * (entity/kind/tag/note) the container POSTs to
 * `POST /api/v1/proposals/{id}/changes`, so the wire contract is unchanged.
 */
/** A real graph entity — offered by the Modify/Remove picker so a staged
 * change always resolves to something that actually exists. */
export interface EntityOption {
  id: string;
  name: string;
  kindLabel: string;
}

export interface ChangeFormDrawerProps {
  open: boolean;
  proposalName: string;
  /** Kind options — derived from the slice's existing changes. */
  kinds: readonly string[];
  /** The real graph entities — Modify/Remove pick from this list (never free text). */
  entities: readonly EntityOption[];
  onClose: () => void;
  /** Resolves when the BFF accepted the change; rejects with a message otherwise. */
  onSubmit: (change: NewChange) => Promise<void>;
}

/** UI change types → the wire `tag`. "Relationship" is an ADD of a connector. */
type ChangeType = "add" | "modify" | "remove" | "relationship";

const TYPES: readonly {
  id: ChangeType;
  label: string;
  hint: string;
  tag: NewChange["tag"];
}[] = [
  { id: "add", label: "Add an entity", hint: "A new thing in the model.", tag: "ADD" },
  {
    id: "modify",
    label: "Modify an entity",
    hint: "Change an existing thing.",
    tag: "MOD",
  },
  { id: "remove", label: "Remove an entity", hint: "Delete a thing.", tag: "DEL" },
  {
    id: "relationship",
    label: "Add a relationship",
    hint: "Connect two things.",
    tag: "ADD",
  },
];

/** Field errors for the non-relationship branches (add free text / existing picker). */
function validateEntityField(opts: {
  isExisting: boolean;
  entityPicked: boolean;
  entity: string;
}): Record<string, string> {
  if (opts.isExisting) {
    return opts.entityPicked ? {} : { entityId: "Pick the entity this change touches." };
  }
  return opts.entity.trim() === ""
    ? { entity: "Name the entity this change touches." }
    : {};
}

/** Field errors for the relationship branch. */
function validateRelFields(
  from: string,
  rel: string,
  to: string,
): Record<string, string> {
  const next: Record<string, string> = {};
  if (from.trim() === "") next.from = "Name the entity the relationship starts from.";
  if (rel.trim() === "")
    next.rel = "Say how they relate — e.g. serves, owns, relates to.";
  if (to.trim() === "") next.to = "Name the entity the relationship points to.";
  return next;
}

export function ChangeFormDrawer({
  open,
  proposalName,
  kinds,
  entities,
  onClose,
  onSubmit,
}: Readonly<ChangeFormDrawerProps>) {
  const [type, setType] = useState<ChangeType>("add");
  const [entity, setEntity] = useState("");
  const [entityId, setEntityId] = useState("");
  const [kind, setKind] = useState(kinds[0] ?? "Task");
  const [from, setFrom] = useState("");
  const [rel, setRel] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState<string>();

  const isRel = type === "relationship";
  // Modify/Remove touch a thing that must already exist — pick it from the
  // real graph instead of free text, so a typo can't stage an unresolvable change.
  const isExisting = type === "modify" || type === "remove";
  const active = TYPES.find((t) => t.id === type) ?? TYPES[0];
  const sortedEntities = [...entities].sort((a, b) => a.name.localeCompare(b.name));

  const reset = () => {
    setEntity("");
    setEntityId("");
    setFrom("");
    setRel("");
    setTo("");
    setNote("");
    setErrors({});
  };

  const submit = () => {
    const picked = sortedEntities.find((e) => e.id === entityId);
    const next = isRel
      ? validateRelFields(from, rel, to)
      : validateEntityField({ isExisting, entityPicked: picked !== undefined, entity });
    if (note.trim() === "")
      next.note = "Say what changed — the human sentence reviewers read.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    let change: NewChange;
    if (isRel) {
      change = {
        entity: `${from.trim()} → ${rel.trim()} → ${to.trim()}`,
        kind: "Relationship",
        tag: "ADD",
        note: note.trim(),
      };
    } else if (isExisting && picked !== undefined) {
      change = {
        entity: picked.name,
        kind: picked.kindLabel,
        tag: active.tag,
        note: note.trim(),
      };
    } else {
      change = { entity: entity.trim(), kind, tag: active.tag, note: note.trim() };
    }

    setPending(true);
    setSubmitError(undefined);
    onSubmit(change)
      .then(reset)
      .catch((error: unknown) => {
        setSubmitError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        setPending(false);
      });
  };

  let entityFields: ReactNode;
  if (isExisting) {
    entityFields = (
      <Select
        label="Entity *"
        value={entityId}
        error={errors.entityId}
        helperText="Picked from the real graph — Modify/Remove can't target a made-up entity."
        onChange={(event) => {
          setEntityId(event.target.value);
        }}
        className="mb-3.5"
      >
        <option value="">Select an entity…</option>
        {sortedEntities.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name} ({e.kindLabel})
          </option>
        ))}
      </Select>
    );
  } else if (isRel) {
    entityFields = (
      <>
        <TextInput
          label="From entity *"
          placeholder="e.g. Square POS"
          value={from}
          error={errors.from}
          onChange={(event) => {
            setFrom(event.target.value);
          }}
          className="mb-3.5"
        />
        <TextInput
          label="Relationship *"
          placeholder="e.g. serves, owns, relates to"
          value={rel}
          error={errors.rel}
          helperText="How the two entities relate — the connector type."
          onChange={(event) => {
            setRel(event.target.value);
          }}
          className="mb-3.5"
        />
        <TextInput
          label="To entity *"
          placeholder="e.g. Sales transactions"
          value={to}
          error={errors.to}
          onChange={(event) => {
            setTo(event.target.value);
          }}
          className="mb-3.5"
        />
      </>
    );
  } else {
    entityFields = (
      <>
        <TextInput
          label="Entity *"
          placeholder="e.g. Iced chai latte"
          value={entity}
          error={errors.entity}
          onChange={(event) => {
            setEntity(event.target.value);
          }}
          className="mb-3.5"
        />
        <Select
          label="Kind"
          value={kind}
          helperText="What type of thing it is."
          onChange={(event) => {
            setKind(event.target.value);
          }}
          className="mb-3.5"
        >
          {kinds.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </Select>
      </>
    );
  }

  return (
    <Drawer
      open={open}
      title={`Stage a change — ${proposalName}`}
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="zap" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" disabled={pending} onClick={submit}>
            {pending ? "Staging…" : "Stage change"}
          </Button>
        </>
      }
    >
      <p className="m-0 mb-4 text-sm leading-relaxed text-text-muted">
        Adds one draft edit to <b className="font-semibold text-text">{proposalName}</b>{" "}
        for review. It stages onto the proposal — it does{" "}
        <b className="font-semibold text-text">not</b> publish or touch the live model
        until the proposal is merged and released.
      </p>

      <fieldset className="mb-4 border-0 p-0">
        <legend className="mb-2 block text-sm font-medium text-text">
          What kind of change?
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={type === t.id}
              onClick={() => {
                setType(t.id);
                setErrors({});
              }}
              className={cx(
                "flex cursor-pointer flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left transition-colors duration-150",
                type === t.id
                  ? "border-accent bg-accent-soft"
                  : "border-border-strong bg-raised hover:border-accent",
              )}
            >
              <b className="text-md font-semibold text-text">{t.label}</b>
              <span className="text-sm text-text-muted">{t.hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {entityFields}

      <TextInput
        label="What changed *"
        placeholder={
          isRel
            ? "e.g. the POS feeds the sales transactions dataset"
            : "e.g. new menu item — dairy-free flag set"
        }
        value={note}
        error={errors.note}
        helperText="One plain sentence — this is what reviewers read in the changelog."
        onChange={(event) => {
          setNote(event.target.value);
        }}
      />
      {submitError !== undefined && (
        <div
          role="alert"
          className="mt-3.5 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {submitError}
        </div>
      )}
    </Drawer>
  );
}
