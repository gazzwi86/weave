import { cx } from "./cx";

/**
 * Chip — the mock's entity chip (`.echip`); with `onRemove` it becomes the
 * removable filter chip (`.fchip`: accent pill with an × button).
 */
export interface ChipProps {
  label: string;
  onRemove?: () => void;
  className?: string;
}

export function Chip({ label, onRemove, className }: Readonly<ChipProps>) {
  if (!onRemove) {
    return (
      <span
        className={cx(
          "inline-flex items-center gap-1.5 bg-hover border border-border rounded-md px-2 py-[3px] text-sm text-text",
          className,
        )}
      >
        {label}
      </span>
    );
  }
  return (
    <span
      className={cx(
        "inline-flex items-center gap-[5px] bg-accent-soft border border-accent rounded-full py-[3px] pl-[9px] pr-1.5 text-sm text-accent",
        className,
      )}
    >
      {label}
      <button
        type="button"
        aria-label={`Remove ${label}`}
        onClick={onRemove}
        className="flex p-0 bg-transparent border-none text-inherit cursor-pointer"
      >
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </span>
  );
}
