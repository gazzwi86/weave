"use client";

import { useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, RefObject } from "react";

import { Icon } from "@ui/atoms/Icon";

/**
 * NavTree — collapsible document tree, GitHub-PR-file-column style (mock
 * `.wk-tree`: `.wk-frow` folders with derived counts, `.wk-prow` files,
 * indented `.wk-kids` guides). WAI-ARIA treeview keyboard support: arrows,
 * Home/End, Enter/Space, roving tabindex. Controlled `activeId` + `onSelect`.
 */
export interface NavTreeNode {
  id: string;
  label: string;
  /** Present ⇒ folder (collapsible); absent ⇒ file (selectable). */
  children?: readonly NavTreeNode[];
  /** Dashed pill after a file label — e.g. "draft". */
  badge?: string;
}

export interface NavTreeProps {
  nodes: readonly NavTreeNode[];
  /** Controlled active file id. */
  activeId?: string;
  onSelect: (id: string) => void;
  /** Accessible name for the tree. */
  label?: string;
  /** Folder ids that start collapsed. */
  defaultCollapsed?: readonly string[];
}

const isFolder = (
  node: NavTreeNode,
): node is NavTreeNode & { children: readonly NavTreeNode[] } =>
  node.children !== undefined;

/** Files under a node — the folder count pill (derived, never hardcoded). */
const fileCount = (node: NavTreeNode): number =>
  node.children
    ? node.children.reduce((sum, child) => sum + fileCount(child), 0)
    : 1;

function collectVisible(
  nodes: readonly NavTreeNode[],
  collapsed: ReadonlySet<string>,
  out: string[] = [],
): string[] {
  for (const node of nodes) {
    out.push(node.id);
    if (node.children && !collapsed.has(node.id))
      collectVisible(node.children, collapsed, out);
  }
  return out;
}

function indexNodes(
  nodes: readonly NavTreeNode[],
  byId: Map<string, NavTreeNode>,
  parentOf: Map<string, string>,
  parent?: string,
) {
  for (const node of nodes) {
    byId.set(node.id, node);
    if (parent !== undefined) parentOf.set(node.id, parent);
    if (node.children) indexNodes(node.children, byId, parentOf, node.id);
  }
}

/* ---- keyboard (WAI-ARIA treeview) ---------------------------------------- */

interface TreeKeyArgs {
  node: NavTreeNode;
  visible: readonly string[];
  collapsed: ReadonlySet<string>;
  parentOf: ReadonlyMap<string, string>;
  moveFocus: (id: string | undefined) => void;
  toggleFolder: (id: string) => void;
  activate: (node: NavTreeNode) => void;
}

function arrowRight({ node, collapsed, moveFocus, toggleFolder }: TreeKeyArgs) {
  if (!isFolder(node)) return;
  if (collapsed.has(node.id)) toggleFolder(node.id);
  else moveFocus(node.children[0]?.id);
}

function arrowLeft({ node, collapsed, parentOf, moveFocus, toggleFolder }: TreeKeyArgs) {
  if (isFolder(node) && !collapsed.has(node.id)) toggleFolder(node.id);
  else moveFocus(parentOf.get(node.id));
}

/** Runs the treeview action for a key. Returns true when handled. */
function runTreeKey(key: string, args: TreeKeyArgs): boolean {
  const { node, visible, moveFocus, activate } = args;
  const index = visible.indexOf(node.id);
  switch (key) {
    case "ArrowDown":
      moveFocus(visible[index + 1]);
      break;
    case "ArrowUp":
      moveFocus(index > 0 ? visible[index - 1] : undefined);
      break;
    case "ArrowRight":
      arrowRight(args);
      break;
    case "ArrowLeft":
      arrowLeft(args);
      break;
    case "Home":
      moveFocus(visible[0]);
      break;
    case "End":
      moveFocus(visible[visible.length - 1]);
      break;
    case "Enter":
    case " ":
      activate(node);
      break;
    default:
      return false;
  }
  return true;
}

/* ---- icons ---------------------------------------------------------------- */

const ChevronIcon = () => <Icon name="chevron-down" size={11} strokeWidth={2.2} />;
const FolderIcon = () => <Icon name="folder" size={13} />;
/* The mock's `.wk-prow` file glyph is the scroll symbol. */
const FileIcon = () => <Icon name="scroll" size={12} />;

/* ---- rows ----------------------------------------------------------------- */

const FOCUS_RING =
  "[li:focus-visible>&]:ring-1 [li:focus-visible>&]:ring-inset [li:focus-visible>&]:ring-accent";
const COUNT_PILL =
  "ml-auto rounded-full border bg-overlay px-1.5 font-mono text-2xs text-text-subtle";

function FolderRow({ node, open }: Readonly<{ node: NavTreeNode; open: boolean }>) {
  return (
    <div
      className={`flex cursor-pointer items-center gap-1.5 rounded-[7px] px-[7px] py-[5px] text-md font-semibold text-text-muted select-none hover:bg-hover hover:text-text ${FOCUS_RING}`}
    >
      <span
        className={`inline-flex transition-transform duration-150 ease-out ${open ? "" : "-rotate-90"}`}
      >
        <ChevronIcon />
      </span>
      <FolderIcon />
      <span>{node.label}</span>
      <span className={`${COUNT_PILL} border-border`}>{fileCount(node)}</span>
    </div>
  );
}

function FileRow({ node, active }: Readonly<{ node: NavTreeNode; active: boolean }>) {
  return (
    <div
      className={`flex cursor-pointer items-center gap-[7px] overflow-hidden rounded-[7px] px-[7px] py-1 text-md whitespace-nowrap ${
        active
          ? "bg-accent-soft font-semibold text-accent [&_svg]:opacity-100"
          : "text-text-muted hover:bg-hover hover:text-text [&_svg]:opacity-60"
      } ${FOCUS_RING}`}
    >
      <span className="flex-none">
        <FileIcon />
      </span>
      <span className="truncate">{node.label}</span>
      {node.badge !== undefined && (
        <span className={`${COUNT_PILL} border-dashed border-border italic`}>
          {node.badge}
        </span>
      )}
    </div>
  );
}

interface TreeCtx {
  collapsed: ReadonlySet<string>;
  activeId?: string;
  tabStopId?: string;
  itemRefs: RefObject<Map<string, HTMLLIElement>>;
  onItemClick: (event: MouseEvent, node: NavTreeNode) => void;
}

function TreeItem({ node, ctx }: Readonly<{ node: NavTreeNode; ctx: TreeCtx }>) {
  const children = node.children;
  const folder = children !== undefined;
  const open = children !== undefined && !ctx.collapsed.has(node.id);
  return (
    <li
      role="treeitem"
      aria-expanded={folder ? open : undefined}
      aria-selected={folder ? undefined : ctx.activeId === node.id}
      tabIndex={node.id === ctx.tabStopId ? 0 : -1}
      data-treeid={node.id}
      ref={(el) => {
        if (el) ctx.itemRefs.current.set(node.id, el);
        else ctx.itemRefs.current.delete(node.id);
      }}
      onClick={(event) => ctx.onItemClick(event, node)}
      className="outline-none"
    >
      {folder ? (
        <FolderRow node={node} open={open} />
      ) : (
        <FileRow node={node} active={ctx.activeId === node.id} />
      )}
      {open ? (
        <ul role="group" className="ml-[9px] border-l border-border-soft pl-1">
          {children.map((child) => (
            <TreeItem key={child.id} node={child} ctx={ctx} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/* ---- tree ------------------------------------------------------------------ */

export function NavTree({
  nodes,
  activeId,
  onSelect,
  label = "Documents",
  defaultCollapsed = [],
}: Readonly<NavTreeProps>) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(defaultCollapsed),
  );
  const [focusId, setFocusId] = useState<string>();
  const itemRefs = useRef(new Map<string, HTMLLIElement>());

  const { byId, parentOf } = useMemo(() => {
    const ids = new Map<string, NavTreeNode>();
    const parents = new Map<string, string>();
    indexNodes(nodes, ids, parents);
    return { byId: ids, parentOf: parents };
  }, [nodes]);

  const visible = collectVisible(nodes, collapsed);
  const tabStopId =
    focusId !== undefined && visible.includes(focusId) ? focusId : visible[0];

  const toggleFolder = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const moveFocus = (id: string | undefined) => {
    if (id === undefined) return;
    setFocusId(id);
    itemRefs.current.get(id)?.focus();
  };

  const activate = (node: NavTreeNode) => {
    if (isFolder(node)) toggleFolder(node.id);
    else onSelect(node.id);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const id = (event.target as HTMLElement).dataset.treeid;
    const node = id === undefined ? undefined : byId.get(id);
    if (node === undefined) return;
    const handled = runTreeKey(event.key, {
      node,
      visible,
      collapsed,
      parentOf,
      moveFocus,
      toggleFolder,
      activate,
    });
    if (handled) event.preventDefault();
  };

  const onItemClick = (event: MouseEvent, node: NavTreeNode) => {
    event.stopPropagation();
    setFocusId(node.id);
    activate(node);
  };

  const ctx: TreeCtx = { collapsed, activeId, tabStopId, itemRefs, onItemClick };

  return (
    <ul
      role="tree"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className="text-md"
    >
      {nodes.map((node) => (
        <TreeItem key={node.id} node={node} ctx={ctx} />
      ))}
    </ul>
  );
}
