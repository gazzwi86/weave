import { cx } from "@ui/atoms/cx";

/**
 * MarkdownDiff — a rendered markdown diff block (mock `.md-diff`):
 * mono lines, added lines green-tinted, deleted red-tinted, context subtle.
 */
export type DiffLineKind = "add" | "del" | "ctx";
export type DiffLine = readonly [DiffLineKind, string];

const LINE_CLASSES: Record<DiffLineKind, string> = {
  add: "text-success bg-success/10",
  del: "text-danger bg-danger/10",
  ctx: "text-text-subtle",
};

export interface MarkdownDiffProps {
  lines: readonly DiffLine[];
  className?: string;
}

export function MarkdownDiff({ lines, className }: Readonly<MarkdownDiffProps>) {
  return (
    <pre
      className={cx(
        "overflow-x-auto whitespace-pre rounded-lg border border-border bg-bg px-3.5 py-3 font-mono text-sm leading-[1.7]",
        className,
      )}
    >
      {lines.map(([kind, text], i) => (
        <span key={i} className={cx("block", LINE_CLASSES[kind])}>
          {text}
        </span>
      ))}
    </pre>
  );
}
