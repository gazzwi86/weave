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
  DecisionQueueItem,
  GovernanceResponse,
  NewStatement,
  Rule,
  RuleDraftResponse,
  SinglePointOfFailure,
  Statement,
  StatementPatch,
} from "@/lib/schemas/governance";

import { AxiomsTabPanels } from "./AxiomsTabPanels";
import { commitAndToast, confirmAndToast } from "./asyncToast";
import {
  AXIOM_TABS,
  type AxTab,
  type EntityRef,
  type KindOptionGroup,
  type RuleForm,
} from "./axiomsDerive";
import { CheckDrawer, type CheckDrawerSeed } from "./CheckDrawer";
import { StatementDrawer } from "./StatementDrawer";
import type { StatusFilter } from "./StatementsPanel";
import { useAxiomsDrawers } from "./useAxiomsDrawers";

/* Re-exported so the route container can read the connect-key state without
 * importing a molecule directly (app routes may only reach for templates). */
export { aiConfigured } from "@ui/molecules/connect-key/ConnectKeyNotice";

/**
 * AxiomsTemplate — the `/rules` page (Phase 3a, replacing the deleted
 * `/governance`). UI word is "Rules"; code word stays `axiom` — table
 * `axiom`, MCP tool `axiom.propose`, this directory
 * (`ui/templates/axioms/`), this component name. Nobody renamed the code
 * side because the underlying model concept spans more than SHACL shapes
 * (Phase 4's derivations/vocabulary/questions all key off the same
 * `axiom` row); only the UI-facing copy became "Rules". Do not "fix" this
 * mismatch without checking the epic plan first.
 *
 * Five tabs walking the pipeline Statements → Checks → Derivations →
 * Vocabulary → Questions. Statements and Checks are the two panels moved
 * off the deleted Governance page (Checks was "Rules" there; Phase 3b
 * renamed the panel/drawer and grouped rows by source document). The other
 * three are Phase 3b/4
 * placeholders (AxiomsTabPanels.tsx). Governance's Documents tab moved to
 * Import instead (`ui/templates/ingest/`) — a document now enters the system
 * in exactly one place.
 *
 * Sits near the CRAP ceiling (30), same as GovernanceTemplate before it — see
 * that template's history for why: split into AxiomsTabPanels.tsx /
 * useAxiomsDrawers.ts already. CRAP = CC²·(1−cov)³ + CC. The next Rules
 * feature (new drawer/tab/statement) should extract more state, not just add
 * story coverage.
 */
export interface AxiomsTemplateProps {
  /** Governance documents — read here only for the Statements tab's
   *  per-document filter chips; the Documents tab itself lives on Import. */
  documents: GovernanceResponse["documents"];
  statements: readonly Statement[];
  rules: readonly Rule[];
  /** Violations ranked by blast radius, highest cost first (T11) — Checks
   *  tab's decision queue, replacing the old shapes/violations/warnings
   *  scoreboard. */
  decisionQueue: readonly DecisionQueueItem[];
  singlePointsOfFailure: readonly SinglePointOfFailure[];
  /** Stratum-grouped humanised kind options for the rule drawer. */
  kindGroups: readonly KindOptionGroup[];
  /** Kind id → hue for rule target chips. */
  kindColors: Readonly<Partial<Record<string, string>>>;
  /** Node id → name/hue for statement entity chips. */
  entities: Readonly<Partial<Record<string, EntityRef>>>;
  initialTab?: AxTab;
  /** Shape id to pre-expand on the Checks tab (deep link, `?tab=checks&axiom=<shapeId>`). */
  initialRule?: string;
  /** Global "New rule" token (`?newRule=<uuid>`, Topbar/palette) — opens the
   *  rule drawer on the Checks tab, same query-token convention as Explore's
   *  New entity/relationship. */
  openNewRuleToken?: string;
  /** Open an entity on the Explore canvas — falls back to a toast when absent. */
  onOpenEntity?: (id: string) => void;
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

/** Literal id — this template renders once per page, so it cannot collide. */
const SHAPE_NOTE = "gate-axioms-shape";

/** A rule's fields, in the check drawer's edit-seed shape (also used by the
 *  `?axiom=` deep link — same edit form either way). */
function seedFromRule(rule: Rule): CheckDrawerSeed {
  return {
    name: rule.id,
    targetKindId: rule.targetKind,
    path: rule.path,
    severity: rule.severity === "violation" ? "Violation" : "Warning",
    message: rule.message,
  };
}

const NEW_LABEL: Partial<Record<AxTab, string>> = {
  statements: "New statement",
  checks: "New rule",
};

export function AxiomsTemplate({
  documents,
  statements,
  rules,
  decisionQueue,
  singlePointsOfFailure,
  kindGroups,
  kindColors,
  entities,
  initialTab = "statements",
  initialRule,
  openNewRuleToken,
  onOpenEntity,
  gates = {},
  onDraftRule,
  aiDisabled,
  onConnectKey,
  onCommitRule,
  onRetireRule,
  onCreateStatement,
  onSaveStatement,
  onDeleteStatement,
}: Readonly<AxiomsTemplateProps>) {
  const { toast } = useToast();
  const router = useRouter();
  const openEntity =
    onOpenEntity ??
    ((id: string) => {
      toast("info", `Opening ${entities[id]?.label ?? id} on the canvas.`);
    });
  const [tab, setTab] = useState<AxTab>(initialTab);
  const [docFilter, setDocFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expandedRule, setExpandedRule] = useState<string | null>(null);
  const drawers = useAxiomsDrawers();
  useOpenOnToken(openNewRuleToken, () => {
    setTab("checks");
    drawers.openCheck(null);
  });
  // `?axiom=<shapeId>` (rules/page.tsx's `initialRule`) opens the check
  // drawer directly, same token convention as `openNewRuleToken` above —
  // distinct from `jumpToShape`, which only expands the row inline.
  useOpenOnToken(initialRule, (ruleId) => {
    setTab("checks");
    const rule = rules.find((r) => r.id === ruleId);
    if (rule !== undefined) drawers.openCheck(seedFromRule(rule));
  });
  // Only the Checks tab's "New rule" writes a SHACL shape (Steward+). "New
  // statement" writes gov_statement (Contributor+, the same graph:stage tier
  // wiki edits cost). Derivations/Vocabulary/Questions have no "New" action
  // yet (placeholders — Phase 3b/4).
  const newGate = tab === "checks" ? gates.shape : gates.stage;
  const newLabel = NEW_LABEL[tab];

  const jumpToShape = (shapeId: string) => {
    setTab("checks");
    setExpandedRule(shapeId);
  };

  const onNew = () => {
    if (tab === "checks") drawers.openCheck(null);
    else if (tab === "statements") drawers.openStatementDrawer(null);
  };

  const compileStatement = (statement: Statement) => {
    drawers.openCheck({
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
          title="Rules"
          sub="Every rule the model carries, from the sentence it came from to the thing that runs. Statements are the governing sentences, quoted from their source. Checks reject bad data. Derivations work out new facts. Vocabulary states what the types mean. Questions asks whether the model is finished."
          actions={
            newLabel === undefined ? undefined : (
              <div className="flex max-w-[260px] flex-col items-end gap-1.5">
                <Button size="md" {...gated(newGate, SHAPE_NOTE)} onClick={onNew}>
                  <Icon name="zap" size={12} />
                  {newLabel}
                </Button>
                {/* One visible reason per surface; every gated "New" control on
                    the page points its aria-describedby here. */}
                <PermissionNote id={SHAPE_NOTE} reason={newGate} />
              </div>
            )
          }
        />
        <Tabs
          tabs={AXIOM_TABS}
          activeId={tab}
          label="Rules pipeline"
          onChange={(id) => {
            setTab(id as AxTab);
          }}
        />
        <AxiomsTabPanels
          tab={tab}
          statements={{
            documents,
            statements,
            activeGraphs: {},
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
          checks={{
            rules,
            decisionQueue,
            singlePointsOfFailure,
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
              drawers.openCheck(seedFromRule(rule));
            },
            onRetireRule: drawers.setRetiring,
            editGate: gated(gates.shape, SHAPE_NOTE),
          }}
        />
      </div>

      <CheckDrawer
        open={drawers.check.open}
        seed={drawers.check.seed}
        kindGroups={kindGroups}
        onDraft={onDraftRule}
        aiDisabled={aiDisabled}
        onConnectKey={onConnectKey}
        onClose={drawers.closeCheck}
        onCommit={(form) => {
          void commitAndToast(
            () => onCommitRule(form),
            drawers.closeCheck,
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
