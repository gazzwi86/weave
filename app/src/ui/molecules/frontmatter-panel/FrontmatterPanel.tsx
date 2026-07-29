import { Avatar } from "@ui/atoms/Avatar";
import { Button } from "@ui/atoms/Button";
import type { GatedProps } from "@ui/atoms/PermissionNote";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { Pill } from "@ui/atoms/Pill";

/**
 * FrontmatterPanel — the wiki page properties side card (mock `.wk-props`
 * Frontmatter card + `.fm-kv` rows): type, title, resource entity chips
 * (schema:about — the wiki→model bridge), tags, the PROV revision line,
 * and an edit callback.
 */
export interface FrontmatterEntity {
  id: string;
  label: string;
  /** Kind hue for the chip dot. */
  color?: string;
}

export interface FrontmatterPanelProps {
  /** OKF page type, e.g. "capability-note". */
  type: string;
  title: string;
  /** Entities this page is about; empty ⇒ "a page about the business itself". */
  resources: readonly FrontmatterEntity[];
  tags: readonly string[];
  /** PROV line — who last revised the page, and when. */
  revisedBy: string;
  revisedWhen: string;
  /** Open the entity in Explore. */
  onEntity: (id: string) => void;
  onEdit?: () => void;
  /** Permission-gate attributes for Edit (see atoms/PermissionNote.tsx). */
  editGate?: GatedProps;
  className?: string;
}

function KV({ k, children }: Readonly<{ k: string; children: React.ReactNode }>) {
  return (
    <div className="flex items-baseline gap-2.5 border-b border-border-soft py-[5px] text-md last:border-b-0">
      <span className="w-[72px] flex-none font-mono text-xs text-text-subtle">{k}</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-[5px] text-text">
        {children}
      </span>
    </div>
  );
}

export function FrontmatterPanel({
  type,
  title,
  resources,
  tags,
  revisedBy,
  revisedWhen,
  onEntity,
  onEdit,
  editGate,
  className,
}: Readonly<FrontmatterPanelProps>) {
  return (
    <div className={cx("rounded-lg border border-border bg-surface p-4", className)}>
      <h2 className="mb-2.5 flex items-center gap-1.5 text-sm font-semibold uppercase tracking-[0.06em] text-text-subtle">
        <Icon name="tag" size={13} />
        Frontmatter
        {onEdit !== undefined && (
          <Button size="sm" className="ml-auto" {...editGate} onClick={onEdit}>
            Edit
          </Button>
        )}
      </h2>
      <KV k="type">
        <span className="font-mono text-sm">{type}</span>
      </KV>
      <KV k="title">{title}</KV>
      <KV k="resource">
        {resources.length === 0 ? (
          <span className="text-sm text-text-subtle">
            none — a page about the business itself
          </span>
        ) : (
          resources.map((r) => (
            <button
              key={r.id}
              type="button"
              title={`schema:about — open ${r.label} in Explore`}
              onClick={() => {
                onEntity(r.id);
              }}
              className="inline-flex cursor-pointer items-center gap-[5px] whitespace-nowrap rounded-full border border-border-strong bg-overlay px-[7px] pb-px font-[inherit] text-md text-text hover:border-accent hover:text-accent"
            >
              {r.color !== undefined && (
                <i
                  aria-hidden
                  className="h-[7px] w-[7px] flex-none rounded-full"
                  style={{ background: r.color }}
                />
              )}
              {r.label}
            </button>
          ))
        )}
      </KV>
      <KV k="tags">
        {tags.map((t) => (
          <Pill key={t}>{t}</Pill>
        ))}
      </KV>
      <div className="mt-2.5 flex items-center gap-[9px] text-md">
        <Avatar name={revisedBy} size={22} />
        <span className="min-w-0 flex-1 text-text-muted">
          Revised by <b className="text-text">{revisedBy}</b>
          <span className="block text-sm text-text-subtle">
            {revisedWhen} · <span className="font-mono text-2xs">prov:wasRevisionOf</span>
          </span>
        </span>
      </div>
    </div>
  );
}
