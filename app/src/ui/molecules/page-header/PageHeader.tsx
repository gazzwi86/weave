import type { ReactNode } from "react";

/**
 * PageHeader — the mock's content-page opener: `.page-eyebrow` accent
 * kicker, `.page-title` h1 (optionally followed by the `Tooltip` "?" atom),
 * `.page-sub` lede, and a right-aligned actions slot (the mock's ghost
 * "New …" buttons).
 */
export interface PageHeaderProps {
  /** Uppercase accent kicker above the title. */
  eyebrow?: string;
  title: string;
  /** Rendered inline after the title — pass the `Tooltip` atom. */
  tooltip?: ReactNode;
  sub?: ReactNode;
  /** Right-aligned actions (buttons). */
  actions?: ReactNode;
}

export function PageHeader({
  eyebrow,
  title,
  tooltip,
  sub,
  actions,
}: Readonly<PageHeaderProps>) {
  return (
    <header className="mb-5">
      {eyebrow !== undefined && (
        <div className="text-sm font-semibold tracking-[.08em] uppercase text-accent mb-1">
          {eyebrow}
        </div>
      )}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="m-0 mb-1 text-[28px] font-bold tracking-[-.01em] text-text">
            {title}
            {tooltip !== undefined && (
              <span className="ml-2 align-middle inline-flex">{tooltip}</span>
            )}
          </h1>
          {sub !== undefined && (
            <p className="m-0 text-md leading-normal text-text-muted">{sub}</p>
          )}
        </div>
        {actions !== undefined && (
          <div className="flex items-center gap-2 shrink-0">{actions}</div>
        )}
      </div>
    </header>
  );
}
