"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { TextArea } from "@ui/atoms/TextArea";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { CheckIcon } from "@ui/molecules/mutation-card/icons";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import { pluralWord } from "./versionsDerive";

/**
 * PublishDrawer — the mock's `#publish-drawer` (Q7D compliance snapshot lives
 * here): the changeset summary, pre-publish checks (SHACL / provenance) and the
 * REQUIRED release note with a real validation error state. When nothing has merged
 * onto the changeset yet, publishing is blocked with an empty state instead of
 * canned rows.
 *
 * GROUPED BY SOURCE PROPOSAL (2026-07-31). It used to be a flat list of at most three
 * rows whose attribution line read the literal words "via proposal" — every group
 * after the first was invisible, and no row said which proposal it came from or why.
 * A group is now a header naming the proposal and its owner, the proposal's intent
 * underneath, and every group is shown. Rows WITHIN a group still truncate: a group is
 * a unit of provenance and dropping one loses a source, whereas the twentieth row of
 * one proposal is detail the Advanced diff holds.
 */
export interface ChangeGroup {
  /** Source proposal's name — the group header. */
  proposal: string;
  owner: string;
  /** prov:hadPlan — why this proposal exists. */
  intent: string;
  changes: readonly { entity: string; note: string; color?: string }[];
}

export interface PublishDrawerProps {
  open: boolean;
  currentVersion: string;
  nextVersion: string;
  warningCount: number;
  /** Live SHACL violation count — same slice as `warningCount`; a Violation
   *  blocks publish, so unlike warnings this can never be a stale snapshot. */
  violationCount: number;
  /** The changeset, one group per proposal merged since the last publish. */
  groups: readonly ChangeGroup[];
  /** First failing shape's id, if any — the preflight row's link target. */
  failingRuleId?: string;
  /** Open Governance › Rules, pre-expanding `failingRuleId` when given. */
  onOpenRule?: (ruleId?: string) => void;
  onClose: () => void;
  onPublish: (releaseNote: string) => void;
}

const SHOWN_CHANGES = 6;

function PreflightRow({
  children,
  ok = true,
}: Readonly<{ children: React.ReactNode; ok?: boolean }>) {
  return (
    <div className="flex items-center gap-2 border-b border-border-soft py-1.5 text-md text-text last:border-b-0">
      <span aria-hidden className={cx("flex-none", ok ? "text-success" : "text-danger")}>
        {ok ? (
          <CheckIcon size={13} strokeWidth={2.4} />
        ) : (
          <Icon name="shield" size={13} />
        )}
      </span>
      <span>{children}</span>
    </div>
  );
}

/** One source proposal's changes, headed by who staged them and why. */
function Group({ group }: Readonly<{ group: ChangeGroup }>) {
  const hidden = group.changes.length - SHOWN_CHANGES;
  return (
    <div className="mb-3 last:mb-0">
      <span className="block text-md font-semibold text-text">
        “{group.proposal}” — {group.owner}
      </span>
      <span className="mb-1 block text-sm leading-relaxed text-text-subtle">
        {group.intent}
      </span>
      {group.changes.slice(0, SHOWN_CHANGES).map((c) => (
        <div
          key={c.entity}
          className="flex gap-2.5 border-b border-border-soft py-1.5 text-md last:border-b-0"
        >
          <span
            aria-hidden
            className="mt-1.5 h-2 w-2 flex-none rounded-full"
            style={{ background: c.color ?? "var(--color-text-subtle)" }}
          />
          <span className="min-w-0 text-text">
            <b className="font-semibold">{c.entity}</b> — {c.note}
          </span>
        </div>
      ))}
      {hidden > 0 && (
        <div className="flex gap-2.5 py-1.5 text-md text-text-muted">
          <span
            aria-hidden
            className="mt-1.5 h-2 w-2 flex-none rounded-full bg-text-subtle"
          />
          <div>
            + {hidden} more change{hidden === 1 ? "" : "s"}
            <span className="block text-sm text-text-subtle">
              view all in the Advanced diff
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function PublishDrawer({
  open,
  currentVersion,
  nextVersion,
  warningCount,
  violationCount,
  groups,
  failingRuleId,
  onOpenRule,
  onClose,
  onPublish,
}: Readonly<PublishDrawerProps>) {
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string>();
  const empty = groups.length === 0;
  const passing = violationCount === 0;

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
      title={`Publish changeset → ${nextVersion}`}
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
            Keep reviewing
          </Button>
          <Button variant="gradient" size="md" disabled={empty} onClick={publish}>
            Publish {nextVersion}
          </Button>
        </>
      }
    >
      {empty ? (
        <EmptyState icon="git" title="No unpublished changes">
          The changeset is empty — merge a proposal to stage the next version, then
          publish it here.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4">
            <span className="mb-1.5 block text-sm font-semibold text-text-muted">
              Changes on the changeset — {groups.length} proposal
              {groups.length === 1 ? "" : "s"} merged since {currentVersion}
            </span>
            {groups.map((group) => (
              <Group key={group.proposal} group={group} />
            ))}
          </div>
          <div className="mb-4">
            <span className="mb-1.5 block text-sm font-semibold text-text-muted">
              Pre-publish checks
            </span>
            <PreflightRow ok={passing}>
              SHACL —{" "}
              <button
                type="button"
                className="cursor-pointer text-accent underline-offset-2 hover:underline"
                onClick={() => onOpenRule?.(failingRuleId)}
              >
                {passing ? (
                  <>
                    pass ·{" "}
                    <b className="font-semibold text-warn">
                      {pluralWord(warningCount, "warning")}
                    </b>{" "}
                    (don&rsquo;t block)
                  </>
                ) : (
                  <>
                    failing ·{" "}
                    <b className="font-semibold text-danger">
                      {pluralWord(violationCount, "violation")}
                    </b>
                  </>
                )}
              </button>
            </PreflightRow>
            <PreflightRow>
              Provenance — every change carries who / when / why
            </PreflightRow>
            <span className="mt-1.5 block text-xs leading-relaxed text-text-subtle">
              A failing Violation-severity check blocks publish — fix the changeset first.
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
