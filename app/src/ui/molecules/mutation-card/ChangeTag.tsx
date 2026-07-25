import { cx } from "@ui/atoms/cx";

/**
 * ChangeTag — the mock's `.chg-tag .chg-*` mono tag, the typed vocabulary of
 * the mutation grammar: ADD (green) / MOD (amber) / DEL (red) / PAGE (accent —
 * wiki page edits ride the same proposal as model changes).
 */
export type ChangeTagVariant = "add" | "mod" | "del" | "page";

const VARIANT_CLASSES: Record<ChangeTagVariant, string> = {
  add: "text-success bg-success/14",
  mod: "text-warn bg-warn/14",
  del: "text-danger bg-danger/14",
  page: "text-accent bg-accent-soft",
};

export interface ChangeTagProps {
  variant: ChangeTagVariant;
  children: React.ReactNode;
  title?: string;
  className?: string;
}

export function ChangeTag({
  variant,
  children,
  title,
  className,
}: Readonly<ChangeTagProps>) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex flex-none items-center rounded-sm px-1.5 py-px font-mono text-2xs font-bold tracking-[0.04em]",
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}
