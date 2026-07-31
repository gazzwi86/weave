"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Chip } from "@ui/atoms/Chip";
import { ConfidenceBar } from "@ui/atoms/ConfidenceBar";
import { IconButton } from "@ui/atoms/IconButton";
import { Icon } from "@ui/atoms/Icon";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { Pill } from "@ui/atoms/Pill";
import { StatusDot } from "@ui/atoms/StatusDot";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { TablePagination } from "@ui/molecules/data-table/TablePagination";
import { FilterBar } from "@ui/molecules/filter-bar/FilterBar";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";
import { PencilIcon, TrashIcon } from "@ui/molecules/mutation-card/icons";
import { useOpenOnToken } from "@ui/templates/workspace-shell/useOpenOnToken";

import type { Activity } from "@/lib/schemas/activity";
import type { Claim } from "@/lib/schemas/interviews";
import type { GlossaryResponse, NewTerm, Term, UpdateTerm } from "@/lib/schemas/terms";

import { NewTermDrawer, type TermFormValues } from "./NewTermDrawer";
import { confidenceFor, provenanceFor, type TermProvenance } from "./termProvenance";

/**
 * GlossaryTemplate — the mock's `#sub-glossary`: dictionary UX over the
 * SKOS-backed terms slice (search + alphabet facets + honest paging), a term
 * detail drawer, and the wave-5 Coverage side panel (entities no term
 * describes — same derivation as the Explore canvas's dashed badges).
 */
export interface GlossaryEntityRef {
  label: string;
  color?: string;
  kindLabel?: string;
}

export interface GlossaryTemplateProps {
  terms: readonly Term[];
  /** Entities no term describes — the BFF derives these from terms × graph. */
  gaps: GlossaryResponse["gaps"];
  /** Node id → display meta for entity chips and gap rows. */
  entities: Readonly<Partial<Record<string, GlossaryEntityRef>>>;
  /** Total graph entities — the coverage denominator. */
  totalEntities: number;
  /** Global "New term" token (`?newTerm=<uuid>`, Topbar/palette) — opens the
   *  new-term drawer, same query-token convention as Explore's New
   *  entity/relationship. */
  openNewTermToken?: string;
  /** Open an entity on the Explore canvas. */
  onOpenEntity?: (id: string) => void;
  /** Jump to the canvas where gaps show as dashed badges. */
  onViewGapsOnCanvas?: () => void;
  /** POST /api/v1/glossary/terms — rejects (ApiError) on validation/conflict. */
  onCreateTerm?: (input: NewTerm) => Promise<void>;
  /** PATCH /api/v1/glossary/terms/\{id\} — rejects (ApiError) on validation/404. */
  onUpdateTerm?: (name: string, input: UpdateTerm) => Promise<void>;
  /** DELETE /api/v1/glossary/terms/\{id\} — rejects (ApiError) on 404. */
  onDeleteTerm?: (name: string) => Promise<void>;
  /** PATCH /api/v1/glossary/terms/\{id\}/confirm — rejects (ApiError) on 404. The
   *  Steward sign-off moving `status` unconfirmed → published. */
  onConfirmTerm?: (name: string) => Promise<void>;
  /** PROV ledger rows — the sign-off evidence. Absent degrades to "no record". */
  activity?: readonly Activity[];
  /** Interview claims — the only place a term-level confidence score exists today. */
  claims?: readonly Claim[];
  /** Jump from the drawer to the full PROV-O record. */
  onOpenProvenance?: (activityId: string) => void;
  /** Reasons the signed-in role may not create terms; `{}` = it may. */
  gates?: Gates;
}

/** Literal id — this template renders once per page, so it cannot collide. */
const GLOSSARY_NOTE = "gate-glossary-create";
const CONFIRM_NOTE = "gate-glossary-confirm";

const PAGE_SIZE = 20;

const ALPHA_BUCKETS: Readonly<Record<string, RegExp>> = {
  "A–F": /^[a-f0-9]/i,
  "G–M": /^[g-m]/i,
  "N–S": /^[n-s]/i,
  "T–Z": /^[t-z]/i,
};

export function filterTerms(
  terms: readonly Term[],
  query: string,
  alpha: string,
): Term[] {
  const q = query.trim().toLowerCase();
  const bucket = ALPHA_BUCKETS[alpha] as RegExp | undefined;
  return terms.filter(
    (t) =>
      (bucket === undefined || bucket.test(t.term)) &&
      (q === "" ||
        t.term.toLowerCase().includes(q) ||
        t.aka.some((a) => a.toLowerCase().includes(q))),
  );
}

function RelationChips({
  term,
  entities,
}: Readonly<{
  term: Term;
  entities: GlossaryTemplateProps["entities"];
}>) {
  const bits = [
    ...(term.broader === ""
      ? []
      : [
          { key: `b-${term.broader}`, label: `↑ ${term.broader}`, title: "Broader term" },
        ]),
    ...term.narrower.map((r) => ({
      key: `n-${r}`,
      label: `↓ ${r}`,
      title: "Narrower term",
    })),
    ...term.related.map((r) => ({
      key: `r-${r}`,
      label: `↔ ${r}`,
      title: "Related term",
    })),
  ];
  if (bits.length === 0 && term.entities.length === 0)
    return <span className="text-xs text-text-subtle">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {bits.map((bit) => (
        <span key={bit.key} title={bit.title}>
          <Chip label={bit.label} />
        </span>
      ))}
      {term.entities.map((id) => {
        const ref = entities[id];
        return (
          <span
            key={id}
            title={ref?.kindLabel}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-hover px-2 py-[3px] text-sm text-text"
          >
            <StatusDot color={ref?.color ?? "var(--color-text-subtle)"} size={7} />
            {ref?.label ?? id}
          </span>
        );
      })}
    </span>
  );
}

function StatusPill({ status }: Readonly<{ status: Term["status"] }>) {
  return (
    <Pill
      variant={status}
      title={
        status === "unconfirmed" ? "AI-suggested — awaiting confirmation" : undefined
      }
    >
      {status}
    </Pill>
  );
}

function CoverageCard({
  gaps,
  entities,
  totalEntities,
  onViewGapsOnCanvas,
}: Readonly<
  Pick<
    GlossaryTemplateProps,
    "gaps" | "entities" | "totalEntities" | "onViewGapsOnCanvas"
  >
>) {
  const covered = totalEntities - gaps.length;
  const pct = totalEntities === 0 ? 0 : Math.round((covered / totalEntities) * 100);
  return (
    <span id="gloss-coverage" className="block">
      <SideCard title="Coverage" icon="book" className="mb-0">
        <span className="mb-1.5 block text-md font-semibold">
          {covered} of {totalEntities} entities have a term
        </span>
        <span className="mb-2 block h-1.5 overflow-hidden rounded-full bg-overlay">
          <span className="block h-full bg-accent" style={{ width: `${String(pct)}%` }} />
        </span>
        <p className="mb-2 text-sm leading-[1.55] text-text-subtle">
          Ontology entities no glossary term describes yet. Drafting one with AI creates
          an unconfirmed term for a steward to sign off.
        </p>
        {/* Scrolls, so it must be reachable by keyboard alone (WCAG 2.1.1). */}
        <div
          tabIndex={0}
          role="group"
          aria-label="Entities with no glossary term"
          className="max-h-[250px] overflow-y-auto rounded-lg border border-border-soft px-2 focus-visible:outline-2 focus-visible:outline-accent"
        >
          {gaps.map((gap) => {
            const ref = entities[gap.id];
            return (
              <div
                key={gap.id}
                className="flex items-center gap-2 border-b border-border-soft py-1.5 text-md last:border-b-0"
              >
                <StatusDot color={ref?.color ?? "var(--color-text-subtle)"} size={8} />
                <b className="min-w-0 flex-1 truncate">{gap.name}</b>
                <Pill className="flex-none">{ref?.kindLabel ?? gap.kind}</Pill>
              </div>
            );
          })}
          {gaps.length === 0 && (
            <p className="my-2.5 text-md text-success">
              Every entity has a glossary term.
            </p>
          )}
        </div>
        <Button
          className="mt-2.5 w-full justify-center"
          title="The same gaps show as dashed book badges on the Explore canvas"
          onClick={onViewGapsOnCanvas}
        >
          <Icon name="graph" size={12} />
          View gaps on canvas
        </Button>
      </SideCard>
    </span>
  );
}

function TermBody({
  term,
  status,
  entities,
  onOpenEntity,
}: Readonly<{
  term: Term;
  status: Term["status"];
  entities: GlossaryTemplateProps["entities"];
  onOpenEntity?: (id: string) => void;
}>) {
  const skos = [
    { label: "skos:broader", values: term.broader === "" ? [] : [term.broader] },
    { label: "skos:narrower", values: term.narrower },
    { label: "skos:related", values: term.related },
  ].filter((row) => row.values.length > 0);
  return (
    <div className="flex flex-col gap-3 px-5 py-4">
      <span>
        <StatusPill status={status} />
      </span>
      <p className="m-0 text-md leading-relaxed text-text">{term.definition}</p>
      {term.aka.length > 0 && (
        <p className="m-0 text-sm text-text-subtle">
          also known as: {term.aka.join(", ")}{" "}
          <span className="font-mono text-2xs">skos:altLabel</span>
        </p>
      )}
      {skos.map((row) => (
        <div key={row.label} className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-2xs text-text-subtle">{row.label}</span>
          {row.values.map((v) => (
            <Chip key={v} label={v} />
          ))}
        </div>
      ))}
      {term.entities.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-[.06em] text-text-subtle">
            Describes
          </div>
          <div className="flex flex-wrap gap-1.5">
            {term.entities.map((id) => {
              const ref = entities[id];
              return (
                <button
                  key={id}
                  type="button"
                  title="Open in Explore"
                  onClick={() => onOpenEntity?.(id)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-hover px-2 py-[3px] text-sm text-text hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <StatusDot color={ref?.color ?? "var(--color-text-subtle)"} size={7} />
                  {ref?.label ?? id}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The evidence panel a sign-off decision needs, in the drawer where the decision
 * is made (council review item 20). Confidence is shown when the data actually
 * carries one; where it does not, the panel says so rather than leaving a reviewer
 * to assume a blank means "high".
 */
function EvidencePanel({
  confidence,
  provenance,
  onOpenProvenance,
}: Readonly<{
  confidence?: number;
  provenance?: TermProvenance;
  onOpenProvenance?: (activityId: string) => void;
}>) {
  return (
    <div className="rounded-lg border border-border-soft bg-raised p-3">
      <div className="mb-1.5 text-xs font-semibold tracking-[.06em] text-text-subtle uppercase">
        Evidence
      </div>
      {confidence === undefined ? (
        <p className="m-0 text-sm text-text-subtle">
          No confidence score recorded for this term.
        </p>
      ) : (
        <ConfidenceBar value={confidence} />
      )}
      {provenance === undefined ? (
        <p className="m-0 mt-2 text-sm text-text-subtle">
          No provenance record — this term was not created through a logged run.
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-1.5">
          <p className="m-0 text-sm text-text">
            {provenance.activity} — <b>{provenance.agent}</b>
            {provenance.onBehalfOf !== undefined &&
              ` on behalf of ${provenance.onBehalfOf}`}
            <span className="text-text-subtle"> · {provenance.when}</span>
          </p>
          {provenance.approximate && (
            <p className="m-0 text-xs text-warn">
              Batch run — this record covers the run the term came out of, not the term
              itself.
            </p>
          )}
          {provenance.plan !== undefined && (
            <details className="text-sm text-text-muted">
              <summary className="cursor-pointer text-accent">
                prov:hadPlan — the prompt the agent followed
              </summary>
              <p className="m-0 mt-1.5 border-l-2 border-border-soft pl-2 text-sm leading-relaxed whitespace-pre-line">
                {provenance.plan}
              </p>
            </details>
          )}
          {onOpenProvenance !== undefined && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-center"
              onClick={() => {
                onOpenProvenance(provenance.id);
              }}
            >
              <Icon name="scroll" size={12} />
              Open in the activity ledger
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function TermDrawer({
  term,
  entities,
  confidence,
  provenance,
  onOpenProvenance,
  onConfirm,
  confirming,
  confirmGate,
  onOpenEntity,
  onClose,
}: Readonly<{
  term: Term | null;
  entities: GlossaryTemplateProps["entities"];
  confidence?: number;
  provenance?: TermProvenance;
  onOpenProvenance?: (activityId: string) => void;
  onConfirm: (name: string) => void;
  confirming: boolean;
  /** Reason a Steward-only "Confirm term" is blocked; `undefined` = may confirm. */
  confirmGate?: string;
  onOpenEntity?: (id: string) => void;
  onClose: () => void;
}>) {
  const status: Term["status"] = term?.status ?? "published";
  return (
    <Drawer
      open={term !== null}
      title={term?.term ?? "Term"}
      icon={
        <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="book" size={14} />
        </span>
      }
      onClose={onClose}
      footer={
        term !== null && status === "unconfirmed" ? (
          <div className="flex flex-col items-start gap-1.5">
            <Button
              variant="gradient"
              disabled={confirming}
              {...gated(confirmGate, CONFIRM_NOTE)}
              onClick={() => {
                onConfirm(term.term);
              }}
            >
              Confirm term
            </Button>
            <PermissionNote id={CONFIRM_NOTE} reason={confirmGate} />
          </div>
        ) : undefined
      }
    >
      {term !== null && (
        <>
          <TermBody
            term={term}
            status={status}
            entities={entities}
            onOpenEntity={onOpenEntity}
          />
          <div className="px-5 pb-4">
            <EvidencePanel
              confidence={confidence}
              provenance={provenance}
              onOpenProvenance={onOpenProvenance}
            />
          </div>
        </>
      )}
    </Drawer>
  );
}

export function GlossaryTemplate({
  terms,
  gaps,
  entities,
  totalEntities,
  openNewTermToken,
  onOpenEntity,
  onViewGapsOnCanvas,
  onCreateTerm,
  onUpdateTerm,
  onDeleteTerm,
  onConfirmTerm,
  activity = [],
  claims = [],
  onOpenProvenance,
  gates = {},
}: Readonly<GlossaryTemplateProps>) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [alpha, setAlpha] = useState("all");
  const [page, setPage] = useState(1);
  const [openTerm, setOpenTerm] = useState<string | null>(null);
  const [confirmingTerm, setConfirmingTerm] = useState(false);
  // `token` bumps on every open so the keyed drawer remounts with fresh state
  // (GoalDrawer's reset-with-a-key pattern) whether creating or editing.
  const [drawer, setDrawer] = useState<{
    open: boolean;
    term: Term | null;
    token: number;
  }>({
    open: false,
    term: null,
    token: 0,
  });
  const [savingTerm, setSavingTerm] = useState(false);
  const [deleting, setDeleting] = useState<Term | null>(null);
  useOpenOnToken(openNewTermToken, () => {
    setDrawer((cur) => ({ open: true, term: null, token: cur.token + 1 }));
  });

  const openDrawer = (term: Term | null) => {
    setDrawer((cur) => ({ open: true, term, token: cur.token + 1 }));
  };
  const closeDrawer = () => {
    setDrawer((cur) => ({ ...cur, open: false, term: null }));
  };

  const handleSaveTerm = (values: TermFormValues) => {
    const editing = drawer.term;
    if (editing !== null) {
      if (onUpdateTerm === undefined) return;
      setSavingTerm(true);
      onUpdateTerm(editing.term, {
        definition: values.definition,
        aka: values.aka,
        broader: values.broader,
        narrower: values.narrower,
        related: values.related,
        entities: values.entities,
      })
        .then(() => {
          closeDrawer();
          toast("success", `“${editing.term}” updated.`);
        })
        .catch((err: unknown) => {
          toast("error", err instanceof Error ? err.message : "Could not save the term.");
        })
        .finally(() => {
          setSavingTerm(false);
        });
      return;
    }
    if (onCreateTerm === undefined) return;
    setSavingTerm(true);
    onCreateTerm(values)
      .then(() => {
        closeDrawer();
        toast(
          "success",
          `“${values.term}” created — unconfirmed until a steward signs off.`,
        );
      })
      .catch((err: unknown) => {
        toast("error", err instanceof Error ? err.message : "Could not create the term.");
      })
      .finally(() => {
        setSavingTerm(false);
      });
  };

  const handleConfirmTerm = (name: string) => {
    if (onConfirmTerm === undefined) return;
    setConfirmingTerm(true);
    onConfirmTerm(name)
      .then(() => {
        toast(
          "success",
          `“${name}” confirmed — it's now part of the published glossary.`,
        );
      })
      .catch((err: unknown) => {
        toast(
          "error",
          err instanceof Error ? err.message : "Could not confirm the term.",
        );
      })
      .finally(() => {
        setConfirmingTerm(false);
      });
  };

  const confirmDeleteTerm = () => {
    const term = deleting;
    if (term === null || onDeleteTerm === undefined) return;
    onDeleteTerm(term.term)
      .then(() => {
        setDeleting(null);
        if (openTerm === term.term) setOpenTerm(null);
        toast("success", `“${term.term}” deleted.`);
      })
      .catch((err: unknown) => {
        setDeleting(null);
        toast("error", err instanceof Error ? err.message : "Could not delete the term.");
      });
  };

  // Entities the linked-entities checkbox picker offers, grouped by kind — every
  // entity the page knows the display meta for, not just today's gaps.
  const entityOptions = Object.entries(entities)
    .filter((entry): entry is [string, GlossaryEntityRef] => entry[1] !== undefined)
    .map(([id, ref]) => ({ id, label: ref.label, kindLabel: ref.kindLabel ?? "Other" }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const filtered = filterTerms(terms, search, alpha);
  const clampedPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const rows = filtered.slice((clampedPage - 1) * PAGE_SIZE, clampedPage * PAGE_SIZE);
  const viewing = terms.find((t) => t.term === openTerm) ?? null;

  const columns: readonly DataTableColumn<Term>[] = [
    {
      id: "term",
      header: "Term",
      width: "200px",
      render: (t) => (
        <>
          <b>{t.term}</b>
          {t.aka.length > 0 && (
            <span className="block text-xs text-text-subtle">
              also: {t.aka.join(", ")}
            </span>
          )}
        </>
      ),
    },
    {
      id: "definition",
      header: "Definition",
      render: (t) => <span className="text-text-muted">{t.definition}</span>,
    },
    {
      id: "relations",
      header: "Relations & links",
      width: "230px",
      render: (t) => <RelationChips term={t} entities={entities} />,
    },
    {
      id: "status",
      header: "Status",
      width: "110px",
      render: (t) => <StatusPill status={t.status} />,
    },
    {
      id: "actions",
      width: "72px",
      // Always-visible pencil/trash IconButtons — the goals convention
      // (GoalCard), not a hover reveal nobody discovers.
      render: (t) => (
        <span
          className="flex justify-end gap-1"
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          <IconButton
            size="xs"
            aria-label={`Edit term ${t.term}`}
            {...gated(gates.glossary, GLOSSARY_NOTE)}
            onClick={() => {
              openDrawer(t);
            }}
          >
            <PencilIcon size={12} />
          </IconButton>
          <IconButton
            size="xs"
            aria-label={`Delete term ${t.term}`}
            {...gated(gates.glossary, GLOSSARY_NOTE)}
            onClick={() => {
              setDeleting(t);
            }}
          >
            <TrashIcon size={12} />
          </IconButton>
        </span>
      ),
    },
  ];

  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-[1340px] px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Glossary"
          sub="The shared language of the café — SKOS-backed, linked into the model. Unconfirmed terms were suggested by AI and await a steward's sign-off."
          actions={
            <>
              {/* Column, and capped: PageHeader's actions slot is `shrink-0`,
                  so an uncapped sentence in here squeezes the title and lede. */}
              <div className="flex max-w-[260px] flex-col items-end gap-1.5">
                <Button
                  variant="gradient"
                  size="sm"
                  {...gated(gates.glossary, GLOSSARY_NOTE)}
                  onClick={() => {
                    openDrawer(null);
                  }}
                >
                  + New term
                </Button>
                <PermissionNote id={GLOSSARY_NOTE} reason={gates.glossary} />
              </div>
              {gaps.length > 0 && (
                <a
                  href="#gloss-coverage"
                  className="inline-flex items-center gap-1.5 rounded-full border border-warn/45 bg-warn/10 px-3 py-1.5 text-sm text-warn no-underline hover:border-warn"
                >
                  <Icon name="shield" size={12} />
                  {gaps.length} entities have no matching term — review
                </a>
              )}
            </>
          }
        />
        <FilterBar
          searchValue={search}
          onSearchChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          searchPlaceholder={`Search ${String(terms.length)} terms…`}
          searchLabel="Search terms"
          chips={["all", ...Object.keys(ALPHA_BUCKETS)].map((b) => ({
            id: b,
            label: b === "all" ? "All" : b,
            active: alpha === b,
          }))}
          onChipToggle={(id) => {
            setAlpha(id);
            setPage(1);
          }}
        />
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_320px]">
          <DataTable
            label="Glossary terms"
            columns={columns}
            rows={rows}
            rowKey={(t) => t.term}
            onRowClick={(t) => {
              setOpenTerm(t.term);
            }}
            empty={
              <p className="m-0 text-center text-md text-text-subtle">No terms match.</p>
            }
            footer={
              <TablePagination
                total={filtered.length}
                page={clampedPage}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
              />
            }
          />
          <CoverageCard
            gaps={gaps}
            entities={entities}
            totalEntities={totalEntities}
            onViewGapsOnCanvas={onViewGapsOnCanvas}
          />
        </div>
      </div>
      <TermDrawer
        term={viewing}
        entities={entities}
        confidence={viewing === null ? undefined : confidenceFor(viewing.term, claims)}
        provenance={viewing === null ? undefined : provenanceFor(viewing, activity)}
        onOpenProvenance={onOpenProvenance}
        onConfirm={handleConfirmTerm}
        confirming={confirmingTerm}
        confirmGate={gates.glossaryConfirm}
        onOpenEntity={onOpenEntity}
        onClose={() => {
          setOpenTerm(null);
        }}
      />
      <NewTermDrawer
        key={drawer.token}
        open={drawer.open}
        term={drawer.term}
        existingTerms={terms.map((t) => t.term)}
        entityOptions={entityOptions}
        saving={savingTerm}
        onClose={closeDrawer}
        onSave={handleSaveTerm}
      />
      <ConfirmModal
        open={deleting !== null}
        title={`Delete term “${deleting?.term ?? ""}”?`}
        body="The linked entities stay in the model — only the glossary term and its links are removed."
        confirmLabel="Delete"
        onConfirm={confirmDeleteTerm}
        onClose={() => {
          setDeleting(null);
        }}
      />
    </main>
  );
}
