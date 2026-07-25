import { cx } from "./cx";

/**
 * Toggle — the mock's `.toggle-sw` switch (dock rows, settings).
 * Real `role="switch"` button: Space/Enter toggle for free, label clickable.
 */
export interface ToggleProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  /** Visible label; without one, pass `aria-label`. */
  label?: string;
  "aria-label"?: string;
  disabled?: boolean;
  className?: string;
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
  className,
  "aria-label": ariaLabel,
}: Readonly<ToggleProps>) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cx(
        "inline-flex items-center gap-2 bg-transparent border-none p-0 cursor-pointer text-md text-text-muted",
        "disabled:opacity-50 disabled:cursor-not-allowed",
        className,
      )}
    >
      {label !== undefined && <span>{label}</span>}
      <span
        aria-hidden
        className={cx(
          "relative w-[30px] h-[17px] rounded-full border shrink-0 transition-colors duration-150",
          checked ? "bg-accent-soft border-accent" : "bg-overlay border-border-strong",
        )}
      >
        <span
          className={cx(
            "absolute top-[1.5px] w-3 h-3 rounded-full transition-[left,background-color] duration-150",
            checked ? "left-[14px] bg-accent" : "left-[2px] bg-text-subtle",
          )}
        />
      </span>
    </button>
  );
}
