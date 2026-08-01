"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { Tabs } from "@ui/molecules/tabs/Tabs";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { useToast } from "@ui/organisms/feedback/ToastProvider";
import { useOpenOnToken } from "@ui/templates/workspace-shell/useOpenOnToken";

import type {
  GovernanceResponse,
  NewStatement,
  Rule,
  RuleDraftResponse,
  Statement,
  StatementPatch,
} from "@/lib/schemas/governance";
import type { WikiPage } from "@/lib/schemas/wiki";

import { AddDocumentDrawer } from "./AddDocumentDrawer";
import { commitAndToast, confirmAndToast } from "./asyncToast";
import { GovernanceTabPanels } from "./GovernanceTabPanels";
import { GovernanceViewerDrawer } from "./GovernanceViewerDrawer";
import { RuleDrawer } from "./RuleDrawer";
import { StatementDrawer } from "./StatementDrawer";
import type { StatusFilter } from "./StatementsPanel";
import { useGovernanceDrawers } from "./useGovernanceDrawers";
import type { EntityRef, KindOptionGroup, RuleForm } from "./governanceDerive";

/* Re-exported so the route container can read the connect-key state without
 * importing a molecule directly (app routes may only reach for templates). */
export { aiConfigured } from "@ui/molecules/connect-key/ConnectKeyNotice";

/**
 * GovernanceTemplate — the Governance section (round-2 decision A): ONE page,
 * three tabs walking the pipeline Documents → Statements → Rules. Sources are
 * extracted into sourced statements; the checkable ones compile to SHACL
 * shapes that validate the model.
 *
 * Sits near the CRAP ceiling (30) after already being split into
 * GovernanceTabPanels.tsx / GovernanceViewerDrawer.tsx / useGovernanceDrawers.ts.
 * CRAP = CC²·(1−cov)³ + CC, and coverage already discounts the cov term here, so
 * a rising score is almost pure CC growth. Per the "never raise the threshold"
 * rule: the next governance feature (new drawer/tab/ODRL statement) should
 * extract more state into useGovernanceDrawers.ts or a reducer, not just add
 * story coverage — a test-only fix leaves the actual complexity unchanged.
 */
export type GovTab = "docs" | "statements" | "rules";

export interface GovernanceTemplateProps {
  documents: GovernanceResponse["documents"];
  statements: readonly Statement[];
  rules: readonly Rule[];
  stats: GovernanceResponse["stats"];
  /** Stratum-grouped humanised kind options for the rule drawer. */
  kindGroups: readonly KindOptionGroup[];
  /** Kind id → hue for rule target chips. */
  kindColors: Readonly<Partial<Record<string, string>>>;
  /** Node id → name/hue for `{{ent:…}}` chips in document bodies. */
  entities: Readonly<Partial<Record<string, EntityRef>>>;
  /** Wiki page per governance document name (W2 one substrate). */
  docPages: Readonly<Partial<Record<string, WikiPage>>>;
  initialTab?: GovTab;
  /** Shape id to pre-expand on the Rules tab (deep link from e.g. the Versions
   *  page's compliance chip, `?tab=rules&rule=<shapeId>`). */
  initialRule?: string;
  /** Global "New rule" token (`?newRule=<uuid>`, Topbar/palette) — opens the
   *  rule drawer on the rules tab, same query-token convention as Explore's
   *  New entity/relationship. */
  openNewRuleToken?: string;
  /** Open an entity on the Explore canvas — falls back to a toast when absent. */
  onOpenEntity?: (id: string) => void;
  /** Open a wikilink target in the Wiki — falls back to a toast when absent. */
  onOpenWikilink?: (path: string) => void;
  /** Deep-link to a document's editable wiki page (`/wiki?page=…`) — the
   * view-document Edit hand-off (W2 dual-surface). Falls back to a toast. */
  onEditDocument?: (docName: string) => void;
  /** Reasons the signed-in role may not edit shapes; `{}` = it may. */
  gates?: Gates;
  /** Plain-language rule → drafted shape (POST /api/v1/governance/rule-draft). */
  onDraftRule: (description: string) => Promise<RuleDraftResponse>;
  /** True when no model key is connected — drafting pauses, hand authoring does not. */
  aiDisabled?: boolean;
  onConnectKey?: () => void;
  /** POST /api/v1/governance/rule — commits a shape; overwrite-in-place if the
   * id already exists (edit == commit). */
  onCommitRule: (form: RuleForm) => Promise<void>;
  /** DELETE /api/v1/governance/rule/\{id\} — retires a shape. */
  onRetireRule: (rule: Rule) => Promise<void>;
  /** POST /api/v1/governance/statement */
  onCreateStatement: (form: NewStatement) => Promise<void>;
  /** PATCH /api/v1/governance/statement/\{name\} */
  onSaveStatement: (name: string, patch: StatementPatch) => Promise<void>;
  /** DELETE /api/v1/governance/statement/\{name\} */
  onDeleteStatement: (statement: Statement) => Promise<void>;
}

const TABS = [
  { id: "docs", label: "Documents" },
  { id: "statements", label: "Statements" },
  { id: "rules", label: "Rules" },
] as const;

/** Literal id — this template renders once per page, so it cannot collide. */
const SHAPE_NOTE = "gate-governance-shape";

const NEW_LABEL: Record<GovTab, string> = {
  docs: "Add document",
  statements: "New statement",
  rules: "New rule",
};

function PipelineStrip() {
  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-text-muted">
      <b className="font-semibold text-text">Documents</b>
      <span aria-hidden className="text-text-subtle">
        →
      </span>
      <b className="font-semibold text-text">Statements</b>
      <span aria-hidden className="text-text-subtle">
        →
      </span>
      <b className="font-semibold text-text">Rules</b>
      <span>
        — sources are extracted into statements; the checkable ones compile to SHACL rules
        that validate the model.
      </span>
    </div>
  );
}

export function GovernanceTemplate({
  documents,
  statements,
  rules,
  stats,
  kindGroups,
  kindColors,
  entities,
  docPages,
  initialTab = "docs",
  initialRule,
  openNewRuleToken,
  onOpenEntity,
  onOpenWikilink,
  onEditDocument,
  gates = {},
  onDraftRule,
  aiDisabled,
  onConnectKey,
  onCommitRule,
  onRetireRule,
  onCreateStatement,
  onSaveStatement,
  onDeleteStatement,
}: Readonly<GovernanceTemplateProps>) {
  const { toast } = useToast();
  const router = useRouter();
  const openEntity =
    onOpenEntity ??
    ((id: string) => {
      toast("info", `Opening ${entities[id]?.label ?? id} on the canvas.`);
    });
  const [tab, setTab] = useState<GovTab>(initialTab);
  const [docFilter, setDocFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [activeGraphs, setActiveGraphs] = useState<
    Readonly<Partial<Record<string, boolean>>>
  >({});
  const [expandedRule, setExpandedRule] = useState<string | null>(initialRule ?? null);
  const drawers = useGovernanceDrawers();
  useOpenOnToken(openNewRuleToken, () => {
    setTab("rules");
    drawers.openRuleDrawer(null);
  });
  // Only the Rules tab's "New rule" writes a SHACL shape (Steward+). "New
  // statement" writes gov_statement (Contributor+, the same graph:stage tier
  // wiki edits cost). "Add document" opens the wiki-page creation drawer,
  // gated the same way.
  const newGate = tab === "rules" ? gates.shape : gates.stage;

  const openStatements = (docName: string) => {
    setDocFilter(docName);
    setStatusFilter("all");
    drawers.setViewingDoc(null);
    setTab("statements");
  };

  const jumpToShape = (shapeId: string) => {
    setTab("rules");
    setExpandedRule(shapeId);
  };

  const toggleGraph = (docName: string) => {
    const next = !(activeGraphs[docName] ?? true);
    setActiveGraphs((cur) => ({ ...cur, [docName]: next }));
    toast(
      next ? "success" : "info",
      next
        ? `“${docName}” policy graph activated — its compiled shapes run again.`
        : `“${docName}” policy graph deactivated — its shapes stop running (sh:deactivated true).`,
    );
  };

  const onNew = () => {
    if (tab === "docs") drawers.setAddDocOpen(true);
    else if (tab === "rules") drawers.openRuleDrawer(null);
    else drawers.openStatementDrawer(null);
  };

  const compileStatement = (statement: Statement) => {
    drawers.openRuleDrawer({
      name: `${statement.name.replace(/[^A-Za-z]/g, "")}Shape`,
      path: "",
      severity: statement.rfc === "MUST" ? "Violation" : "Warning",
      message: statement.quote,
    });
    toast(
      "info",
      `Drafting a shape from “${statement.name}” — review it before committing.`,
    );
  };

  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-[1140px] px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Constitution rules"
          sub="The shapes the model must satisfy — the source documents, the statements extracted from them, and the rules that enforce the checkable ones."
          actions={
            <div className="flex max-w-[260px] flex-col items-end gap-1.5">
              <Button size="md" {...gated(newGate, SHAPE_NOTE)} onClick={onNew}>
                <Icon name="zap" size={12} />
                {NEW_LABEL[tab]}
              </Button>
              {/* One visible reason per surface; every gated "New" control on
                  the page points its aria-describedby here. */}
              <PermissionNote id={SHAPE_NOTE} reason={newGate} />
            </div>
          }
        />
        <PipelineStrip />
        <Tabs
          tabs={TABS}
          activeId={tab}
          label="Governance pipeline"
          onChange={(id) => {
            setTab(id as GovTab);
          }}
        />
        <GovernanceTabPanels
          tab={tab}
          docs={{
            documents,
            statements,
            activeGraphs,
            onToggleGraph: toggleGraph,
            onViewDocument: drawers.setViewingDoc,
            onReconcile: (name) => {
              toast(
                "info",
                `Re-reading ${name} — comparing its statements against the model and rules…`,
              );
            },
            onViewStatements: openStatements,
            onEditDocument,
          }}
          statements={{
            documents,
            statements,
            activeGraphs,
            docFilter,
            statusFilter,
            onDocFilter: setDocFilter,
            onStatusFilter: setStatusFilter,
            onOpenShape: jumpToShape,
            onCompile: compileStatement,
            entities,
            onOpenEntity: openEntity,
            onEditStatement: (statement) => {
              drawers.openStatementDrawer({
                name: statement.name,
                document: statement.document,
                section: statement.section,
                quote: statement.quote,
                rfc: statement.rfc,
              });
            },
            onDeleteStatement: drawers.setDeletingStatement,
            editGate: gated(gates.stage, SHAPE_NOTE),
          }}
          rules={{
            rules,
            stats,
            kindColors,
            expandedRule,
            onToggleRule: (id) => {
              setExpandedRule((cur) => (cur === id ? null : id));
            },
            onFixWithAI: (rule, fail) => {
              toast(
                "error",
                "AI assist is unavailable right now — the result row has everything needed to fix it by hand.",
                {
                  actionLabel: "Retry",
                  onAction: () => {
                    toast(
                      "success",
                      `AI assist is back — drafting a fix for ${fail.focus.split("/").pop() ?? fail.focus}.`,
                    );
                  },
                },
              );
            },
            // `fail.node` is the graph node id (RuleRow.tsx), not the IRI — the
            // Entities page reads it straight off `?selected=` (RuleFailSchema.node).
            onOpenInstance: (node) => {
              router.push(`/entities?selected=${encodeURIComponent(node)}`);
            },
            onEditRule: (rule) => {
              drawers.openRuleDrawer({
                name: rule.id,
                targetKindId: rule.targetKind,
                path: rule.path,
                severity: rule.severity === "violation" ? "Violation" : "Warning",
                message: rule.message,
              });
            },
            onRetireRule: drawers.setRetiring,
            editGate: gated(gates.shape, SHAPE_NOTE),
          }}
        />
      </div>

      <GovernanceViewerDrawer
        documents={documents}
        viewingDoc={drawers.viewingDoc}
        statements={statements}
        docPages={docPages}
        activeGraphs={activeGraphs}
        entities={entities}
        onClose={() => {
          drawers.setViewingDoc(null);
        }}
        onViewStatements={openStatements}
        onEntity={openEntity}
        onOpenWikilink={onOpenWikilink}
        onEditDocument={onEditDocument}
      />
      <AddDocumentDrawer
        open={drawers.addDocOpen}
        categories={[...new Set(documents.map((d) => d.category))]}
        onClose={() => {
          drawers.setAddDocOpen(false);
        }}
        onCreate={(title) => {
          drawers.setAddDocOpen(false);
          toast(
            "success",
            `Draft policy page “${title}” created — statements are extracted for review once it's saved in the Wiki.`,
          );
        }}
      />
      <RuleDrawer
        open={drawers.ruleDrawer.open}
        seed={drawers.ruleDrawer.seed}
        kindGroups={kindGroups}
        onDraft={onDraftRule}
        aiDisabled={aiDisabled}
        onConnectKey={onConnectKey}
        onClose={drawers.closeRuleDrawer}
        onCommit={(form) => {
          void commitAndToast(
            () => onCommitRule(form),
            drawers.closeRuleDrawer,
            toast,
            `${form.name} committed — it now checks every merge at ${form.severity} severity.`,
          );
        }}
      />
      <StatementDrawer
        open={drawers.statementDrawer.open}
        seed={drawers.statementDrawer.seed}
        documents={documents.map((d) => d.name)}
        onClose={drawers.closeStatementDrawer}
        onCreate={(form) => {
          void commitAndToast(
            () => onCreateStatement(form),
            drawers.closeStatementDrawer,
            toast,
            `“${form.name}” added.`,
          );
        }}
        onSave={(name, patch) => {
          void commitAndToast(
            () => onSaveStatement(name, patch),
            drawers.closeStatementDrawer,
            toast,
            `“${name}” saved.`,
          );
        }}
      />
      <ConfirmModal
        open={drawers.retiring !== null}
        title={`Retire ${drawers.retiring?.id ?? "shape"}?`}
        body="Edits stop being checked against it; existing results clear."
        confirmLabel="Retire"
        onConfirm={() => {
          const rule = drawers.retiring;
          if (rule === null) return;
          void confirmAndToast(
            () => onRetireRule(rule),
            () => {
              drawers.setRetiring(null);
            },
            toast,
            `${rule.id} retired — its results were cleared.`,
          );
        }}
        onClose={() => {
          drawers.setRetiring(null);
        }}
      />
      <ConfirmModal
        open={drawers.deletingStatement !== null}
        title={`Delete “${drawers.deletingStatement?.name ?? "statement"}”?`}
        body="The statement and any dictates link are removed. If it's enforced by a rule, retire the rule first."
        confirmLabel="Delete"
        onConfirm={() => {
          const statement = drawers.deletingStatement;
          if (statement === null) return;
          void confirmAndToast(
            () => onDeleteStatement(statement),
            () => {
              drawers.setDeletingStatement(null);
            },
            toast,
            `“${statement.name}” deleted.`,
          );
        }}
        onClose={() => {
          drawers.setDeletingStatement(null);
        }}
      />
    </main>
  );
}
