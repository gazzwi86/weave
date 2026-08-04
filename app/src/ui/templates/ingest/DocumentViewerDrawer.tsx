import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { EntityRef } from "@ui/templates/axioms/axiomsDerive";

import type { GovernanceResponse, Statement } from "@/lib/schemas/governance";
import type { WikiPage } from "@/lib/schemas/wiki";

import { DocViewerDrawer } from "./DocViewerDrawer";

/**
 * DocumentViewerDrawer — wraps DocViewerDrawer with its "is a document even
 * selected" + fallback-handler branches, extracted out of ImportTemplate (was
 * GovernanceTemplate before the Documents tab moved here in Phase 3a) to keep
 * that function's cyclomatic complexity down. Renamed from
 * GovernanceViewerDrawer to match its new file name.
 */
export interface DocumentViewerDrawerProps {
  documents: GovernanceResponse["documents"];
  viewingDoc: string | null;
  statements: readonly Statement[];
  docPages: Readonly<Partial<Record<string, WikiPage>>>;
  activeGraphs: Readonly<Partial<Record<string, boolean>>>;
  entities: Readonly<Partial<Record<string, EntityRef>>>;
  onClose: () => void;
  onViewStatements: (docName: string) => void;
  onEntity: (id: string) => void;
  onOpenWikilink?: (path: string) => void;
  onEditDocument?: (docName: string) => void;
}

export function DocumentViewerDrawer({
  documents,
  viewingDoc,
  statements,
  docPages,
  activeGraphs,
  entities,
  onClose,
  onViewStatements,
  onEntity,
  onOpenWikilink,
  onEditDocument,
}: Readonly<DocumentViewerDrawerProps>) {
  const { toast } = useToast();
  const viewing = documents.find((d) => d.name === viewingDoc);
  if (viewing === undefined) return null;

  const onWikilink =
    onOpenWikilink ??
    ((path: string) => {
      toast("info", `Opening [[${path}]] in the Wiki.`);
    });
  const onEdit =
    onEditDocument === undefined
      ? () => {
          toast("info", `Opening “${viewing.name}” in the Wiki editor.`);
        }
      : () => {
          onEditDocument(viewing.name);
        };

  return (
    <DocViewerDrawer
      open
      document={viewing}
      statements={statements.filter((s) => s.document === viewing.name)}
      page={docPages[viewing.name]}
      graphActive={activeGraphs[viewing.name] ?? true}
      entities={entities}
      onClose={onClose}
      onViewStatements={onViewStatements}
      onWikilink={onWikilink}
      onEntity={onEntity}
      onEdit={onEdit}
    />
  );
}
