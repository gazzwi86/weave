"use client";

import { useMemo, useState } from "react";

import { Button } from "@ui/atoms/Button";
import { PermissionNote, gated, type GatedProps } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { Pill } from "@ui/atoms/Pill";
import { SearchInput } from "@ui/atoms/SearchInput";
import { Select } from "@ui/atoms/select/Select";
import { Skeleton } from "@ui/atoms/Skeleton";
import { TextInput } from "@ui/atoms/TextInput";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { FrontmatterPanel } from "@ui/molecules/frontmatter-panel/FrontmatterPanel";
import { NavTree } from "@ui/molecules/nav-tree/NavTree";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { RevisionList } from "@ui/molecules/revision-list/RevisionList";
import type { Revision } from "@ui/molecules/revision-list/RevisionList";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { WikiPageRenderer } from "@ui/molecules/wiki-page/WikiPageRenderer";
import type { WikiBlock } from "@ui/molecules/wiki-page/WikiPageRenderer";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { NewChange } from "@/lib/schemas/proposals";
import { WikiPageTypeSchema } from "@/lib/schemas/wiki";
import type { WikiPage, WikiPageMeta } from "@/lib/schemas/wiki";

/** Page-type union, derived from the schema (WikiPageType isn't re-exported). */
type WikiPageType = WikiPage["type"];

import { EditorPane } from "./EditorPane";
import { parseBody } from "./wikiParse";
import type { WikiEntityRef, WikiStatementRef } from "./wikiParse";
import { buildWikiTree } from "./wikiTree";

/**
 * WikiTemplate — the mock's `#sub-wiki` three-pane screen: document NavTree |
 * page body (`WikiPageRenderer`, annotation hover cards) | frontmatter panel.
 * Edit mode is `EditorPane` — a CodeMirror markdown source pane with a live
 * rendered preview alongside it (Save → PAGE-change toast) — History is a
 * Drawer of the PROV revision chain, Delete confirms and
 * offers an undo toast, and the home view carries the Coverage side card
 * (entities without pages, scaffold action). All display data is derived from
 * the wiki / graph / governance slices via props.
 */
/** Literal id — this template renders once per page, so it cannot collide. */
const WIKI_NOTE = "gate-wiki-edit";

export interface WikiTemplateProps {
  /** Workspace display name — Better Auth's `organization.name`, fetched once by the shell. */
  workspaceName: string;
  pages: readonly WikiPageMeta[];
  sections: Readonly<Record<string, string>>;
  /** Every graph node — coverage, entity chips and the link search. */
  entities: readonly WikiEntityRef[];
  /** Extracted governance statements — annotation hover cards. */
  statements: readonly WikiStatementRef[];
  /** Selected page id; null = wiki home. */
  activeId: string | null;
  /** Full page for `activeId`, once loaded. */
  page?: WikiPage;
  pageLoading?: boolean;
  /** Open proposal wiki edits ride on. */
  proposalName?: string;
  onSelectPage: (id: string | null) => void;
  /**
   * Stage a PAGE change (save / delete / scaffold / new page) onto the proposal.
   * Optimistic: the caller resolves the POST and drives exactly one of the
   * outcome callbacks — `onSuccess` fires the success toast, `onError` fires an
   * error toast and rolls back the optimistic local state. No callback = no toast.
   */
  onStageChange?: (change: NewChange, outcome: StageOutcome) => void;
  onOpenEntity?: (id: string) => void;
  /** Reasons the signed-in role may not edit the wiki; `{}` = it may. */
  gates?: Gates;
}

/** Outcome of a staged PAGE change — the caller drives exactly one. */
export interface StageOutcome {
  onSuccess: () => void;
  onError: () => void;
}

const SECTION_H =
  "mb-2 mt-5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle";

/** Pages whose `when` reads as recent — the home view's "Recently revised". */
const isRecent = (when: string): boolean => /just now|yesterday|\dd ago/i.test(when);

function CoverageCard({
  uncovered,
  scaffolded,
  onScaffold,
  covered,
  total,
  editGate,
}: Readonly<{
  uncovered: readonly WikiEntityRef[];
  scaffolded: ReadonlySet<string>;
  onScaffold: (e: WikiEntityRef) => void;
  covered: number;
  total: number;
  editGate?: GatedProps;
}>) {
  const pct = total === 0 ? 0 : Math.round((covered / total) * 100);
  return (
    <SideCard title="Coverage" icon="scroll">
      <div className="mb-1.5 flex items-center gap-2.5">
        <span className="text-md font-semibold">
          {covered} of {total} entities have a page
        </span>
      </div>
      <span className="mb-2 block h-1.5 overflow-hidden rounded-full bg-overlay">
        <span className="block h-full bg-accent" style={{ width: `${String(pct)}%` }} />
      </span>
      <p className="mb-2 text-sm leading-[1.55] text-text-subtle">
        A page counts toward an entity when its frontmatter{" "}
        <span className="font-mono text-2xs">resource</span> names that entity’s IRI.
        Scaffolding drafts a page from the entity’s description and relationships —
        unconfirmed until a human saves it to a proposal.
      </p>
      {/* Scrolls, so it must be reachable by keyboard alone (WCAG 2.1.1). */}
      <div
        tabIndex={0}
        role="group"
        aria-label="Entities with no wiki page"
        className="max-h-[250px] overflow-y-auto rounded-lg border border-border-soft px-2 focus-visible:outline-2 focus-visible:outline-accent"
      >
        {uncovered.map((e) => (
          <div
            key={e.id}
            className="flex items-center gap-2 border-b border-border-soft py-1.5 text-md last:border-b-0"
          >
            <span
              aria-hidden
              className="h-2 w-2 flex-none rounded-full"
              style={{ background: e.color }}
            />
            <b className="min-w-0 flex-1 truncate">{e.label}</b>
            <Pill className="flex-none">{e.kindLabel}</Pill>
            {scaffolded.has(e.id) ? (
              <span className="flex-none text-sm text-success">✓ draft staged</span>
            ) : (
              <Button
                className="flex-none"
                title="AI drafts an unconfirmed page from this entity’s description and relationships"
                {...editGate}
                onClick={() => {
                  onScaffold(e);
                }}
              >
                <Icon name="sparkles" size={11} />
                Scaffold
              </Button>
            )}
          </div>
        ))}
        {uncovered.length === 0 && (
          <p className="my-2.5 text-md text-success">Every entity has a wiki page.</p>
        )}
      </div>
    </SideCard>
  );
}

function HomePane({
  workspaceName,
  pages,
  onSelectPage,
}: Readonly<{
  workspaceName: string;
  pages: readonly WikiPageMeta[];
  onSelectPage: (id: string | null) => void;
}>) {
  const recent = pages.filter((p) => isRecent(p.when)).slice(0, 3);
  return (
    <div>
      <h2 className="mb-2 text-[22px] font-bold tracking-[-0.01em] text-text">
        {workspaceName} wiki
      </h2>
      <p className="mb-4 max-w-[680px] text-md leading-[1.75] text-text-muted">
        The model captures the rules; the wiki captures the{" "}
        <b className="text-text">why</b> — culture, rationale and context, written as
        typed markdown pages. Frontmatter links every page to the entities it explains,
        wikilinks connect pages to each other, and the same AI that mines documents keeps
        the two layers honest in both directions.
      </p>
      <h2 className={SECTION_H}>Recently revised</h2>
      {recent.map((p) => (
        <button
          key={p.id}
          type="button"
          className="flex w-full cursor-pointer items-center gap-2.5 border-none bg-transparent px-1 py-2 text-left text-md text-text hover:bg-hover"
          onClick={() => {
            onSelectPage(p.id);
          }}
        >
          <span aria-hidden className="h-2 w-2 flex-none rounded-full bg-accent" />
          <span>
            <b>{p.title}</b> — revised
            <span className="block text-sm text-text-subtle">
              {p.when} · {p.by}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

function HistoryDrawer({
  open,
  page,
  onClose,
}: Readonly<{ open: boolean; page?: WikiPage; onClose: () => void }>) {
  if (page === undefined) return null;
  return (
    <Drawer open={open} title={`${page.title} — history`} size="lg" onClose={onClose}>
      <div className="p-5">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border-strong bg-raised px-2 py-0.5 font-mono text-xs text-text-muted">
            {page.id}.md
          </span>
          <span
            className="rounded-full border border-border-strong bg-raised px-2 py-0.5 font-mono text-xs text-text-muted"
            title="Each revision is a prov:Entity; the edit is a prov:Activity by its agent"
          >
            prov:wasRevisionOf chain · newest first
          </span>
        </div>
        <RevisionList revisions={toRevisions(page)} />
        <p className="mt-3 text-sm text-text-subtle">
          This is the model-wide provenance history filtered to one page — the same
          activities appear under Activity → History.
        </p>
      </div>
    </Drawer>
  );
}

/** The loaded page only counts as current once it matches the selection. */
function currentOf(
  activeId: string | null,
  page: WikiPage | undefined,
): WikiPage | undefined {
  return activeId !== null && page?.id === activeId ? page : undefined;
}

function toRevisions(page: WikiPage): Revision[] {
  const revs = page.revisions ?? [];
  if (revs.length === 0) {
    return [{ who: page.by, when: page.when, summary: "Page created" }];
  }
  return revs.map((r) => ({
    who: r.who,
    when: r.when,
    summary: r.what,
    ...(r.diff === undefined ? {} : { diff: r.diff.map((d) => [d.op, d.text] as const) }),
  }));
}

interface PageViewProps {
  page: WikiPage;
  blocks: readonly WikiBlock[];
  onSelectPage: (id: string | null) => void;
  onEntity: (id: string) => void;
  onEdit: () => void;
  onHistory: () => void;
  onDelete: () => void;
  /** Permission-gate attributes for the write actions (edit / delete). */
  editGate?: GatedProps;
}

function PageView({
  page,
  blocks,
  onSelectPage,
  onEntity,
  onEdit,
  onHistory,
  onDelete,
  editGate,
}: Readonly<PageViewProps>) {
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-start gap-2">
        <h2 className="m-0 flex-1 text-[22px] font-bold tracking-[-0.01em] text-text">
          {page.title}
        </h2>
        <Button
          className="border-danger/40 text-danger hover:border-danger"
          size="md"
          {...editGate}
          onClick={onDelete}
        >
          Delete
        </Button>
        <Button size="md" onClick={onHistory}>
          <Icon name="git" size={12} />
          History
        </Button>
        <Button variant="gradient" size="md" {...editGate} onClick={onEdit}>
          Edit page
        </Button>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-border-strong bg-raised px-2 py-0.5 font-mono text-xs text-text-muted">
          type: {page.type}
        </span>
        <span className="font-mono text-xs text-text-subtle">{page.id}.md</span>
      </div>
      <WikiPageRenderer
        blocks={blocks}
        onWikilink={(path) => {
          onSelectPage(path);
        }}
        onEntity={onEntity}
      />
    </div>
  );
}

interface MainPaneProps extends Omit<PageViewProps, "page"> {
  workspaceName: string;
  activeId: string | null;
  current?: WikiPage;
  pageLoading: boolean;
  editing: boolean;
  visiblePages: readonly WikiPageMeta[];
  entities: readonly WikiEntityRef[];
  /** Extracted-statement lookup — EditorPane's live preview reuses the read view's annotations. */
  statements: ReadonlyMap<string, WikiStatementRef>;
  onCancelEdit: () => void;
  onSave: () => void;
}

function MainPane(props: Readonly<MainPaneProps>) {
  const { activeId, current, pageLoading, editing } = props;
  if (activeId === null)
    return (
      <HomePane
        workspaceName={props.workspaceName}
        pages={props.visiblePages}
        onSelectPage={props.onSelectPage}
      />
    );
  if (current === undefined || pageLoading)
    return (
      <div className="flex flex-col gap-3 py-2">
        <Skeleton width="40%" height={22} />
        <Skeleton height={12} />
        <Skeleton height={12} />
        <Skeleton width="80%" height={12} />
      </div>
    );
  if (editing)
    return (
      <EditorPane
        page={current}
        pages={props.visiblePages.filter((p) => p.id !== current.id)}
        entities={props.entities}
        statements={props.statements}
        onCancel={props.onCancelEdit}
        onSave={props.onSave}
      />
    );
  return <PageView {...props} page={current} />;
}

interface AsidePaneProps {
  current?: WikiPage;
  visiblePages: readonly WikiPageMeta[];
  entityMap: ReadonlyMap<string, WikiEntityRef>;
  uncovered: readonly WikiEntityRef[];
  scaffolded: ReadonlySet<string>;
  entityCount: number;
  onScaffold: (e: WikiEntityRef) => void;
  onEntity: (id: string) => void;
  onEdit: () => void;
  onHistory: () => void;
  editGate?: GatedProps;
}

function AsidePane({
  current,
  visiblePages,
  entityMap,
  uncovered,
  scaffolded,
  entityCount,
  onScaffold,
  onEntity,
  onEdit,
  onHistory,
  editGate,
}: Readonly<AsidePaneProps>) {
  if (current === undefined) {
    return (
      <>
        <SideCard title="The bundle" icon="scroll">
          <div className="flex items-baseline gap-2.5 border-b border-border-soft py-1 text-md">
            <span className="w-[52px] font-mono text-xs text-text-subtle">okf</span>
            <span className="font-mono text-sm">0.1</span>
          </div>
          <div className="flex items-baseline gap-2.5 border-b border-border-soft py-1 text-md">
            <span className="w-[52px] font-mono text-xs text-text-subtle">pages</span>
            <span>{visiblePages.length}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1 pt-1.5">
            {[...new Set(visiblePages.map((p) => p.type))].map((t) => (
              <Pill key={t}>
                {t} · {visiblePages.filter((p) => p.type === t).length}
              </Pill>
            ))}
          </div>
        </SideCard>
        <CoverageCard
          uncovered={uncovered}
          scaffolded={scaffolded}
          onScaffold={onScaffold}
          covered={entityCount - uncovered.length}
          total={entityCount}
          editGate={editGate}
        />
      </>
    );
  }
  return (
    <>
      <FrontmatterPanel
        type={current.type}
        title={current.title}
        resources={current.entities
          .map((id) => entityMap.get(id))
          .filter((e) => e !== undefined)
          .map((e) => ({ id: e.id, label: e.label, color: e.color }))}
        tags={current.tags}
        revisedBy={current.by}
        revisedWhen={current.when}
        onEntity={onEntity}
        onEdit={onEdit}
        editGate={editGate}
      />
      <Button className="mb-4 mt-3 w-full justify-center" onClick={onHistory}>
        View history
      </Button>
      {current.governanceDoc !== undefined && (
        <SideCard title="Governance" icon="shield">
          <p className="m-0 text-sm leading-[1.55] text-text-muted">
            This page <b className="text-text">is</b> the governance document — one
            substrate, two surfaces. Its extracted statements and compiled rules live on
            the Governance tabs.
          </p>
        </SideCard>
      )}
    </>
  );
}

/**
 * NewPageDrawer — free-standing page creation (aside drawer, not modal). Unlike
 * the Coverage-card Scaffold (tied to an entity gap) or Governance → Add document,
 * this creates a page like "Why we exist" from nothing but a title + type. Staging
 * rides the same PAGE-change path as save/scaffold. Remounted via `key` on open so
 * state seeds fresh — no reset effect (mirrors GoalDrawer).
 */
function NewPageDrawer({
  open,
  proposalName,
  onClose,
  onCreate,
}: Readonly<{
  open: boolean;
  proposalName: string;
  onClose: () => void;
  onCreate: (title: string, type: WikiPageType) => void;
}>) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<WikiPageType>("company-note");
  const [error, setError] = useState<string | undefined>(undefined);

  const submit = () => {
    if (title.trim() === "") {
      setError("Give the page a title.");
      return;
    }
    onCreate(title.trim(), type);
  };

  // Closed drawer renders nothing — the Type select's options would otherwise
  // duplicate frontmatter text (e.g. "policy-doc") in the DOM.
  if (!open) return null;

  return (
    <Drawer
      open={open}
      title="New wiki page"
      icon={<Icon name="scroll" size={14} />}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="gradient" onClick={submit}>
            Stage page
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 p-5">
        <p className="m-0 text-sm leading-[1.55] text-text-muted">
          Start a free-standing page — culture, rationale or context that isn’t tied to a
          specific entity. It stages onto <b className="text-text">“{proposalName}”</b> as
          a PAGE change, unconfirmed until someone edits and saves it.
        </p>
        <TextInput
          label="Title"
          placeholder="e.g. Why we exist"
          value={title}
          error={error}
          onChange={(e) => {
            setTitle(e.target.value);
            setError(undefined);
          }}
        />
        <Select
          label="Type"
          value={type}
          onChange={(e) => {
            setType(e.target.value as WikiPageType);
          }}
        >
          {WikiPageTypeSchema.options.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
      </div>
    </Drawer>
  );
}

export function WikiTemplate({
  workspaceName,
  pages,
  sections,
  entities,
  statements,
  activeId,
  page,
  pageLoading = false,
  proposalName = "Menu refresh Q3",
  onSelectPage,
  onStageChange,
  onOpenEntity,
  gates = {},
}: Readonly<WikiTemplateProps>) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [newPageOpen, setNewPageOpen] = useState(false);
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(new Set());
  const [scaffolded, setScaffolded] = useState<ReadonlySet<string>>(new Set());

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const statementMap = useMemo(
    () => new Map(statements.map((s) => [s.name, s])),
    [statements],
  );

  const q = search.trim().toLowerCase();
  const visiblePages = pages.filter(
    (p) =>
      !deletedIds.has(p.id) &&
      (q === "" || p.title.toLowerCase().includes(q) || p.id.includes(q)),
  );
  const tree = buildWikiTree(sections, visiblePages);

  const coveredIds = new Set(visiblePages.flatMap((p) => [...p.entities]));
  const uncovered = entities.filter((e) => !coveredIds.has(e.id));

  const current = currentOf(activeId, page);
  const blocks =
    current === undefined
      ? []
      : parseBody(current.body, { entities: entityMap, statements: statementMap });

  const openEntity = (id: string) => onOpenEntity?.(id);

  /** Route a PAGE change through the caller's POST; no handler ⇒ resolve locally. */
  const stage = (change: NewChange, outcome: StageOutcome) => {
    if (onStageChange) onStageChange(change, outcome);
    else outcome.onSuccess();
  };

  const save = () => {
    setEditing(false);
    const title = current?.title ?? "Wiki page";
    stage(
      { entity: title, kind: "Wiki page", tag: "PAGE", note: `Edited “${title}”.` },
      {
        onSuccess: () => {
          toast("success", `Saved to proposal “${proposalName}” as a PAGE change.`);
        },
        onError: () => {
          // Revert to edit mode so the failed save is retryable (no false
          // "Saved"). The CM buffer isn't lifted, so content re-seeds from the
          // saved page — the retry re-stages the edit, it doesn't restore keystrokes.
          setEditing(true);
          toast(
            "error",
            `Couldn’t save “${title}” to “${proposalName}”. Nothing was staged — try again.`,
          );
        },
      },
    );
  };

  const createPage = (title: string, type: WikiPageType) => {
    setNewPageOpen(false);
    stage(
      {
        entity: title,
        kind: "Wiki page",
        tag: "PAGE",
        note: `Created wiki page “${title}” (${type}).`,
      },
      {
        onSuccess: () => {
          toast(
            "success",
            `Staged a new page “${title}” on “${proposalName}” — unconfirmed until someone edits and saves it.`,
          );
        },
        onError: () => {
          toast("error", `Couldn’t create “${title}”. Nothing was staged — try again.`);
        },
      },
    );
  };

  const scaffold = (e: WikiEntityRef) => {
    setScaffolded((prev) => new Set(prev).add(e.id));
    stage(
      {
        entity: e.label,
        kind: "Wiki page",
        tag: "PAGE",
        note: `AI-scaffolded a draft page for “${e.label}”.`,
      },
      {
        onSuccess: () => {
          toast(
            "success",
            `Scaffolded a draft page for “${e.label}” — unconfirmed until someone edits and saves it.`,
          );
        },
        onError: () => {
          setScaffolded((prev) => {
            const next = new Set(prev);
            next.delete(e.id);
            return next;
          });
          toast(
            "error",
            `Couldn’t scaffold a page for “${e.label}”. Nothing was staged — try again.`,
          );
        },
      },
    );
  };

  const undoDelete = (doomed: WikiPage) => {
    setDeletedIds((prev) => {
      const next = new Set(prev);
      next.delete(doomed.id);
      return next;
    });
    onSelectPage(doomed.id);
    toast("info", `Restored “${doomed.title}” — the DEL PAGE change was dropped.`);
  };

  const deletePage = () => {
    if (current === undefined) return;
    const doomed = current;
    setConfirmingDelete(false);
    setDeletedIds((prev) => new Set(prev).add(doomed.id));
    onSelectPage(null);
    stage(
      {
        entity: doomed.title,
        kind: "Wiki page",
        tag: "PAGE",
        note: `Deleted wiki page “${doomed.title}”.`,
      },
      {
        onSuccess: () => {
          toast(
            "success",
            `Deleted “${doomed.title}” — DEL PAGE recorded on “${proposalName}”.`,
            {
              actionLabel: "Undo",
              onAction: () => {
                undoDelete(doomed);
              },
            },
          );
        },
        onError: () => {
          // Roll back: page returns to the tree and reselects.
          setDeletedIds((prev) => {
            const next = new Set(prev);
            next.delete(doomed.id);
            return next;
          });
          onSelectPage(doomed.id);
          toast(
            "error",
            `Couldn’t delete “${doomed.title}”. It’s still here — try again.`,
          );
        },
      },
    );
  };

  return (
    /*
     * ONE <main>, AND IT STARTS AT THE PAGE HEADER. This was a <div> with the
     * centre column marked <main>, which left PageHeader's <header> outside every
     * landmark — and a <header> that is not inside main/aside/section/article is a
     * `banner`, so it collided with the Topbar's. Measured on /wiki 2026-07-30:
     * landmark-no-duplicate-banner ×1 + landmark-unique ×2. Every other template
     * already roots itself in <main> (settings, glossary, entities, governance…);
     * this one and InterviewsTemplate were the two that did not.
     */
    <main className="mx-auto max-w-[1400px] px-8 py-7">
      <PageHeader
        eyebrow="Constitution"
        title="Wiki"
        sub="The long-form layer of the model — why things are the way they are. Every page is typed markdown whose frontmatter links it to the entities it explains; page edits ride the same proposals as model changes."
      />
      <div className="grid items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)_280px]">
        {/*
         * Both asides carry a name: an <aside> is a `complementary` landmark
         * whether or not it sits inside <main>, and two unnamed complementary
         * landmarks are indistinguishable in a landmark list (axe
         * landmark-unique). The names are what a screen-reader user picks between.
         */}
        <aside aria-label="Pages">
          <SearchInput
            aria-label="Filter pages"
            placeholder="Filter pages…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
            className="mb-2"
          />
          <button
            type="button"
            className={cx(
              "mb-1 flex w-full cursor-pointer items-center gap-2 rounded-sm border-none bg-transparent px-2 py-1.5 text-left text-md hover:bg-hover",
              activeId === null ? "bg-accent-soft text-accent" : "text-text-muted",
            )}
            onClick={() => {
              onSelectPage(null);
            }}
          >
            <Icon name="home" size={12} />
            Wiki home
          </button>
          <Button
            className="mb-2 w-full justify-center"
            {...gated(gates.wiki, WIKI_NOTE)}
            onClick={() => {
              setNewPageOpen(true);
            }}
          >
            <Icon name="scroll" size={12} />
            New page
          </Button>
          {/* One visible reason per surface; every gated wiki control on the
              page points its aria-describedby here. */}
          <PermissionNote id={WIKI_NOTE} reason={gates.wiki} className="mb-2" />
          {tree.length === 0 ? (
            <p className="px-2 py-1.5 text-sm text-text-subtle">
              No page matches “{search}”.
            </p>
          ) : (
            <NavTree
              label="Wiki pages"
              nodes={tree}
              activeId={activeId ?? undefined}
              onSelect={(id) => {
                setEditing(false);
                onSelectPage(id);
              }}
            />
          )}
          <p className="mx-1 mt-2.5 text-xs leading-[1.5] text-text-subtle">
            One OKF bundle — <span className="font-mono">okf_version: “0.1”</span> ·
            concept ID = file path.
          </p>
        </aside>
        <div className="min-w-0">
          <MainPane
            workspaceName={workspaceName}
            activeId={activeId}
            current={current}
            pageLoading={pageLoading}
            editing={editing}
            blocks={blocks}
            visiblePages={visiblePages}
            entities={entities}
            statements={statementMap}
            onSelectPage={onSelectPage}
            onEntity={openEntity}
            onEdit={() => {
              setEditing(true);
            }}
            onHistory={() => {
              setHistoryOpen(true);
            }}
            onDelete={() => {
              setConfirmingDelete(true);
            }}
            editGate={gated(gates.wiki, WIKI_NOTE)}
            onCancelEdit={() => {
              setEditing(false);
            }}
            onSave={save}
          />
        </div>
        <aside aria-label="Page details">
          <AsidePane
            current={current}
            visiblePages={visiblePages}
            entityMap={entityMap}
            uncovered={uncovered}
            scaffolded={scaffolded}
            entityCount={entities.length}
            onScaffold={scaffold}
            onEntity={openEntity}
            onEdit={() => {
              setEditing(true);
            }}
            onHistory={() => {
              setHistoryOpen(true);
            }}
            editGate={gated(gates.wiki, WIKI_NOTE)}
          />
        </aside>
      </div>
      <HistoryDrawer
        open={historyOpen}
        page={current}
        onClose={() => {
          setHistoryOpen(false);
        }}
      />
      <NewPageDrawer
        key={newPageOpen ? "new-open" : "new-closed"}
        open={newPageOpen}
        proposalName={proposalName}
        onClose={() => {
          setNewPageOpen(false);
        }}
        onCreate={createPage}
      />
      <ConfirmModal
        open={confirmingDelete}
        title={`Delete wiki page “${current?.title ?? ""}”?`}
        body={`The page leaves the tree now and is recorded as a DEL PAGE change on “${proposalName}” — history keeps every revision, and reverting the change restores it.`}
        onConfirm={deletePage}
        onClose={() => {
          setConfirmingDelete(false);
        }}
      />
    </main>
  );
}
