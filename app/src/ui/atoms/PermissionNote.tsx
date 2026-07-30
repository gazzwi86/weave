import { Icon } from "./Icon";

/**
 * The permission gate, view side (.SPEC.md §2 "RBAC", decision 2026-07-29).
 *
 * THE RULE: a control a role cannot use is VISIBLE AND DISABLED WITH A REASON,
 * never hidden. Hiding teaches nobody the model and makes the two-tier design
 * invisible, which matters most on a product where contributing is meant to feel
 * open. The server (src/lib/api/handler.ts `requirePermission`) stays the real
 * boundary — this only stops the interface from lying about it.
 *
 * WHY `aria-disabled` AND NOT `disabled`. A `disabled` button leaves the tab
 * order, so a keyboard or screen-reader user can neither reach it nor hear why
 * it is off — the reason becomes hover-only text, which is exactly the WCAG
 * regression the axe gate exists to catch. `aria-disabled` keeps the control
 * focusable and announced as disabled; `Button`/`IconButton` swallow the click
 * so it is inert in fact and not only in label. The reason itself is rendered
 * as VISIBLE text (`PermissionNote`) and pointed at with `aria-describedby`, so
 * sighted, keyboard and screen-reader users all get the same sentence.
 *
 * Colours are the disabled row of docs/standards/design/components.md verbatim
 * (surface / text-subtle / border) — the note itself uses `--color-text-muted`,
 * because it is the ONLY explanation offered and so is not exempt from AA.
 */

/**
 * Attributes that turn a control into its gated state, or nothing at all when
 * `reason` is undefined. Spread onto a `Button`, `IconButton` or `Select`:
 *
 *     `<Button {...gated(gates.merge, noteId)} onClick={onMerge}>Merge</Button>`
 *     `<PermissionNote id={noteId} reason={gates.merge} />`
 *
 * `noteId` must be the id of the `PermissionNote` rendered from the SAME
 * `reason`, so the two appear and disappear together and `aria-describedby`
 * never dangles.
 */
export interface GatedProps {
  "aria-disabled"?: true;
  "aria-describedby"?: string;
}

export function gated(reason: string | undefined, noteId: string): GatedProps {
  return reason === undefined
    ? {}
    : { "aria-disabled": true, "aria-describedby": noteId };
}

export interface PermissionNoteProps {
  /** Target of the gated control's `aria-describedby`. */
  id: string;
  /** The sentence, or undefined when the role may act — then nothing renders. */
  reason?: string;
  className?: string;
}

/** The visible reason a gated control is off. Renders nothing when there is none. */
export function PermissionNote({ id, reason, className }: Readonly<PermissionNoteProps>) {
  if (reason === undefined) return null;
  return (
    <p
      id={id}
      className={[
        "m-0 inline-flex items-start gap-1.5 text-sm leading-snug text-text-muted",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span aria-hidden className="mt-[2px] flex-none">
        <Icon name="shield" size={12} />
      </span>
      {reason}
    </p>
  );
}
