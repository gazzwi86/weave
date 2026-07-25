import type { NavTreeNode } from "@ui/molecules/nav-tree/NavTree";

import type { WikiPageMeta } from "@/lib/schemas/wiki";

/**
 * wikiTree — folds the wiki slice's path-shaped page ids into the `NavTree`
 * node model (GitHub-PR file-column style, .think.md W3). Top-level folders
 * take their labels (and order) from the slice's `sections` map; counts are
 * derived by NavTree itself.
 */
interface Dir {
  dirs: Map<string, Dir>;
  pages: WikiPageMeta[];
}

const newDir = (): Dir => ({ dirs: new Map(), pages: [] });

function toNodes(
  dir: Dir,
  path: string,
  sections: Readonly<Record<string, string>>,
): NavTreeNode[] {
  const folders = [...dir.dirs.entries()].map(([seg, kid]) => ({
    id: path === "" ? seg : `${path}/${seg}`,
    label: path === "" ? (sections[seg] ?? seg) : seg,
    children: toNodes(kid, path === "" ? seg : `${path}/${seg}`, sections),
  }));
  const files = dir.pages.map((p) => ({ id: p.id, label: p.title }));
  return [...folders, ...files];
}

export function buildWikiTree(
  sections: Readonly<Record<string, string>>,
  pages: readonly WikiPageMeta[],
): NavTreeNode[] {
  const root = newDir();
  // Seed top-level folders in the slice's section order.
  for (const key of Object.keys(sections)) root.dirs.set(key, newDir());
  for (const page of pages) {
    const segs = page.id.split("/");
    let cur = root;
    for (const seg of segs.slice(0, -1)) {
      const next = cur.dirs.get(seg) ?? newDir();
      cur.dirs.set(seg, next);
      cur = next;
    }
    cur.pages.push(page);
  }
  // Drop seeded sections that ended up empty (e.g. drafts with no pages).
  for (const [seg, kid] of root.dirs) {
    if (kid.pages.length === 0 && kid.dirs.size === 0) root.dirs.delete(seg);
  }
  return toNodes(root, "", sections);
}
