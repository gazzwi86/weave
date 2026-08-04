"use client";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { Pill } from "@ui/atoms/Pill";
import { PencilIcon } from "@ui/molecules/mutation-card/icons";
import { WikiPageRenderer } from "@ui/molecules/wiki-page/WikiPageRenderer";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import type { EntityRef } from "@ui/templates/axioms/axiomsDerive";

import type { Statement } from "@/lib/schemas/governance";
import type { WikiPage } from "@/lib/schemas/wiki";

import { parseDocBody } from "./docBody";
import type { GovDocument } from "./documentsDerive";

/**
 * DocViewerDrawer — "View document" as a wiki-page-style read (W2 one
 * substrate, two surfaces): the governance document IS its typed wiki page,
 * rendered with the wiki renderer; highlighted sentences are the extracted
 * statements. Without a page (or when its fetch 404s) it falls back to the
 * extracted-statement stubs.
 */
export interface DocViewerDrawerProps {
  open: boolean;
  document: GovDocument;
  /** The document's statements only. */
  statements: readonly Statement[];
  /** The document's wiki page — absent ⇒ stub fallback. */
  page?: WikiPage;
  graphActive: boolean;
  entities: Readonly<Partial<Record<string, EntityRef>>>;
  onClose: () => void;
  onViewStatements: (docName: string) => void;
  onWikilink: (path: string) => void;
  onEntity: (id: string) => void;
  /** Deep-link to the document's editable wiki page (W2 dual-surface).
   * Only offered when the doc has a wiki page to edit. */
  onEdit?: () => void;
}

function StatementStubs({
  document: doc,
  statements,
  onViewStatements,
}: Readonly<Pick<DocViewerDrawerProps, "document" | "statements" | "onViewStatements">>) {
  return (
    <>
      <p className="m-0 mb-1.5 text-sm text-text-muted">
        {statements.length} statement{statements.length === 1 ? "" : "s"} extracted from
        this document:
      </p>
      {statements.map((s) => (
        <button
          key={s.name}
          type="button"
          title="Open this statement's card"
          onClick={() => {
            onViewStatements(doc.name);
          }}
          className="flex w-full cursor-pointer items-baseline gap-2 border-b border-border-soft px-1 py-2 text-left last:border-b-0 hover:bg-hover"
        >
          <b className="flex-none text-md font-semibold text-text">{s.name}</b>
          <span className="flex-none rounded-sm bg-overlay px-1.5 py-px font-mono text-2xs font-bold text-text-muted">
            {s.rfc}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm text-text-muted">
            “{s.quote}”
          </span>
        </button>
      ))}
      <p className="mb-0 mt-3.5 text-xs text-text-subtle">
        This document has no wiki page yet — create one from the Wiki area to give it a
        body.
      </p>
    </>
  );
}

export function DocViewerDrawer({
  open,
  document: doc,
  statements,
  page,
  graphActive,
  entities,
  onClose,
  onViewStatements,
  onWikilink,
  onEntity,
  onEdit,
}: Readonly<DocViewerDrawerProps>) {
  return (
    <Drawer
      open={open}
      title={doc.name}
      size="xl"
      icon={
        <span className="flex h-full w-full items-center justify-center rounded-[8px] bg-kind-policy/20 text-kind-policy">
          <Icon name="scroll" size={15} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          {page !== undefined && onEdit !== undefined && (
            <Button variant="gradient" size="md" onClick={onEdit}>
              <PencilIcon size={12} />
              Edit
            </Button>
          )}
          <Button variant="line" size="md" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="mb-3.5 flex flex-wrap items-center gap-2 border-b border-border-soft pb-3">
        <Pill>{doc.category}</Pill>
        <span className="font-mono text-2xs text-text-subtle" title="Named policy graph">
          named graph · {graphActive ? "active" : "off"}
        </span>
        <span className="text-sm text-text-subtle">
          {statements.length} statement{statements.length === 1 ? "" : "s"} extracted
        </span>
        <span
          className="ml-auto text-xs text-text-subtle"
          title="Governance documents are typed wiki pages (type: policy-doc) — same substrate, two surfaces"
        >
          type: <span className="font-mono">policy-doc</span> · wiki page
        </span>
      </div>
      {page === undefined ? (
        <StatementStubs
          document={doc}
          statements={statements}
          onViewStatements={onViewStatements}
        />
      ) : (
        <>
          <WikiPageRenderer
            blocks={parseDocBody(page.body, statements, entities)}
            onWikilink={onWikilink}
            onEntity={onEntity}
          />
          <p className="mb-0 mt-3.5 text-xs text-text-subtle">
            This is the document&rsquo;s wiki page, rendered here for a quick read —
            highlighted sentences are its extracted statements (
            <span className="font-mono">oa:Annotation · prov:wasQuotedFrom</span>).
          </p>
        </>
      )}
    </Drawer>
  );
}
