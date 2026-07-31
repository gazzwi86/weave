"use client";

import type { ReactNode } from "react";

import { Button } from "@ui/atoms/Button";
import { Chip } from "@ui/atoms/Chip";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import type { GatedProps } from "@ui/atoms/PermissionNote";
import { cx } from "@ui/atoms/cx";
import { CheckIcon, PencilIcon, TrashIcon } from "@ui/molecules/mutation-card/icons";

/**
 * StatementCard — the mock's governance `.std-card` (Q9=C): one sourced
 * governing sentence. Quoted verbatim with its provenance line
 * (prov:wasQuotedFrom · dcterms:source), an RFC-2119 badge mapping to SHACL
 * severity, and either the enforcing shape link or a dashed "Recorded only"
 * state with a compile-to-rule action.
 */
export type RfcLevel = "MUST" | "SHOULD" | "MAY";

const RFC_CLASSES: Record<RfcLevel, string> = {
  MUST: "text-danger bg-danger/13",
  SHOULD: "text-warn bg-warn/13",
  MAY: "text-text-muted bg-overlay",
};

function RfcBadge({ rfc }: Readonly<{ rfc: RfcLevel }>) {
  return (
    <span
      title="RFC-2119 → severity: MUST→Violation · SHOULD→Warning · MAY→Info"
      className={cx(
        "flex-none rounded-sm px-[7px] py-px font-mono text-2xs font-bold",
        RFC_CLASSES[rfc],
      )}
    >
      {rfc}
    </span>
  );
}

export interface StatementCardProps {
  /** Short statement name — e.g. "PAN masking". */
  name: string;
  /** The governing sentence, verbatim. */
  quote: string;
  /** Source document it was extracted from. */
  document: string;
  /** Section within the document — e.g. "§3.4". */
  section: string;
  rfc: RfcLevel;
  /** Enforcing SHACL shape id; absent ⇒ recorded only. */
  enforcedBy?: string;
  /** Open the enforcing shape on the Rules tab. */
  onOpenShape?: () => void;
  /** Compile-to-rule action for recorded-only statements. */
  onCompile?: () => void;
  /** Extra footer chips — e.g. "Modelled as" / "dictates" entity links. */
  chips?: ReactNode;
  /** Always-visible pencil/trash affordance, matching RuleRow's convention. */
  onEdit?: () => void;
  onDelete?: () => void;
  editGate?: GatedProps;
  className?: string;
}

export function StatementCard({
  name,
  quote,
  document: doc,
  section,
  rfc,
  enforcedBy,
  onOpenShape,
  onCompile,
  chips,
  onEdit,
  onDelete,
  editGate,
  className,
}: Readonly<StatementCardProps>) {
  return (
    <div
      className={cx(
        "rounded-lg border border-border bg-surface px-4 py-3.5 transition-[border-color] duration-150 hover:border-border-strong",
        className,
      )}
    >
      <div className="mb-1 flex items-center gap-[9px]">
        <span
          aria-hidden
          className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[7px] bg-kind-policy/20 text-kind-policy"
        >
          <Icon name="shield" size={12} strokeWidth={2} />
        </span>
        <span className="text-[14.5px] font-semibold">{name}</span>
        <RfcBadge rfc={rfc} />
        <Chip label={doc} className={(onEdit ?? onDelete) ? "" : "ml-auto"} />
        {(onEdit ?? onDelete) && (
          <span className="ml-auto flex flex-none gap-1">
            {onEdit && (
              <IconButton
                size="sm"
                aria-label={`Edit ${name}`}
                {...editGate}
                onClick={onEdit}
              >
                <PencilIcon />
              </IconButton>
            )}
            {onDelete && (
              <IconButton
                size="sm"
                aria-label={`Delete ${name}`}
                {...editGate}
                onClick={onDelete}
              >
                <TrashIcon />
              </IconButton>
            )}
          </span>
        )}
      </div>
      <blockquote className="my-2 rounded-r-lg border-l-[3px] border-kind-policy bg-overlay px-3 py-2 text-md italic leading-relaxed text-text">
        “{quote}”
        <span className="mt-[5px] block font-mono text-2xs not-italic text-text-subtle">
          prov:wasQuotedFrom · {doc} {section} · dcterms:source
        </span>
      </blockquote>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {enforcedBy === undefined ? (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-border px-2 py-[3px] text-sm text-text-subtle">
              Recorded only — not machine-checked
            </span>
            {onCompile && (
              <Button onClick={onCompile}>
                <Icon name="sparkles" size={11} />
                Compile to rule with AI
              </Button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={onOpenShape}
            title="Open the enforcing shape on the Rules tab"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-success/45 bg-hover px-2 py-[3px] text-sm text-success"
          >
            <CheckIcon size={11} />
            Enforced by {enforcedBy}
          </button>
        )}
        {chips}
      </div>
    </div>
  );
}
