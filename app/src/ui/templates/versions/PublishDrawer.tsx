"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { TextArea } from "@ui/atoms/TextArea";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { CheckIcon } from "@ui/molecules/mutation-card/icons";
import { Drawer } from "@ui/organisms/feedback/Drawer";

/**
 * PublishDrawer — the mock's `#publish-drawer` (Q7D compliance snapshot lives
 * here): draft change summary, pre-publish checks (SHACL / OWL / provenance)
 * and the REQUIRED release note with a real validation error state. When
 * nothing has merged onto the draft yet, publishing is blocked with an empty
 * state instead of canned rows.
 */
export interface DraftChange {
  entity: string;
  note: string;
  /** Attribution line, e.g. "Shelley · via proposal". */
  who: string;
  /** Dot hue (stratum/kind color). */
  color?: string;
}

export interface PublishDrawerProps {
  open: boolean;
  currentVersion: string;
  nextVersion: string;
  warningCount: number;
  /** Draft rows — changes merged from proposals this session. */
  changes: readonly DraftChange[];
  /** Name of the proposal the draft was merged from. */
  mergedFrom?: string;
  onClose: () => void;
  onPublish: (releaseNote: string) => void;
}

const SHOWN_CHANGES = 3;

function PreflightRow({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex items-center gap-2 border-b border-border-soft py-1.5 text-md text-text last:border-b-0">
      <span aria-hidden className="flex-none text-success">
        <CheckIcon size={13} strokeWidth={2.4} />
      </span>
      <span>{children}</span>
    </div>
  );
}

export function PublishDrawer({
  open,
  currentVersion,
  nextVersion,
  warningCount,
  changes,
  mergedFrom,
  onClose,
  onPublish,
}: Readonly<PublishDrawerProps>) {
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string>();
  const empty = changes.length === 0;

  const publish = () => {
    if (note.trim() === "") {
      setNoteError(
        "A release note is required — it becomes the version's change summary.",
      );
      return;
    }
    setNoteError(undefined);
    onPublish(note.trim());
    setNote("");
  };

  return (
    <Drawer
      open={open}
      title={`Publish draft → ${nextVersion}`}
      size="lg"
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-success/14 text-success">
          <Icon name="git" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="line" size="md" onClick={onClose}>
            Keep drafting
          </Button>
          <Button variant="gradient" size="md" disabled={empty} onClick={publish}>
            Publish {nextVersion}
          </Button>
        </>
      }
    >
      {empty ? (
        <EmptyState icon="git" title="No unpublished changes">
          The draft is empty — merge a proposal to stage the next version, then publish it
          here.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4">
            <span className="mb-1.5 block text-sm font-semibold text-text-muted">
              Changes on the draft
              {mergedFrom === undefined ? "" : ` — merged from “${mergedFrom}”`}
            </span>
            {changes.slice(0, SHOWN_CHANGES).map((c) => (
              <div
                key={c.entity}
                className="flex gap-2.5 border-b border-border-soft py-1.5 text-md last:border-b-0"
              >
                <span
                  aria-hidden
                  className="mt-1.5 h-2 w-2 flex-none rounded-full"
                  style={{ background: c.color ?? "var(--color-text-subtle)" }}
                />
                <div className="min-w-0">
                  <span className="text-text">
                    <b className="font-semibold">{c.entity}</b> — {c.note}
                  </span>
                  <span className="block text-sm text-text-subtle">{c.who}</span>
                </div>
              </div>
            ))}
            {changes.length > SHOWN_CHANGES && (
              <div className="flex gap-2.5 py-1.5 text-md text-text-muted">
                <span
                  aria-hidden
                  className="mt-1.5 h-2 w-2 flex-none rounded-full bg-text-subtle"
                />
                <div>
                  + {changes.length - SHOWN_CHANGES} more changes
                  <span className="block text-sm text-text-subtle">
                    view all in the Advanced diff
                  </span>
                </div>
              </div>
            )}
          </div>
          <div className="mb-4">
            <span className="mb-1.5 block text-sm font-semibold text-text-muted">
              Pre-publish checks
            </span>
            <PreflightRow>
              SHACL — pass ·{" "}
              <b className="font-semibold text-warn">{warningCount} warnings</b>{" "}
              (don&rsquo;t block)
            </PreflightRow>
            <PreflightRow>
              OWL consistency — the model doesn&rsquo;t contradict itself
            </PreflightRow>
            <PreflightRow>
              Provenance — every change carries who / when / why
            </PreflightRow>
            <span className="mt-1.5 block text-xs leading-relaxed text-text-subtle">
              A failing Violation-severity check blocks publish — fix the draft first.
              This snapshot is frozen onto the version.
            </span>
          </div>
          <TextArea
            label="Release note *"
            placeholder="What changed and why — it goes in the team notification and the PROV record."
            value={note}
            error={noteError}
            onChange={(event) => {
              setNote(event.target.value);
              if (noteError !== undefined && event.target.value.trim() !== "")
                setNoteError(undefined);
            }}
          />
          <p className="m-0 mt-3.5 text-sm leading-relaxed text-text-subtle">
            Publishing freezes these changes into immutable{" "}
            <b className="font-semibold text-text">{nextVersion}</b> (
            <span className="font-mono text-xs">prov:wasRevisionOf {currentVersion}</span>
            ), notifies all members, and re-grounds every answer on the new version.
          </p>
        </>
      )}
    </Drawer>
  );
}
