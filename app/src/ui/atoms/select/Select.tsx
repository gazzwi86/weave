import { useId } from "react";
import type { SelectHTMLAttributes } from "react";

import { Field, describedBy, inputClasses } from "../Field";
import { Icon } from "../Icon";

/**
 * Select — native `<select>` styled to match the dark-glass form controls,
 * with a themed chevron replacing the browser's default arrow (which reads
 * poorly on dark surfaces) and a hover treatment consistent with the rest of
 * the form atoms. Shared foundation for every dropdown in the app; pass
 * `<option>`s as children same as a plain select.
 */
export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export function Select({
  label,
  error,
  helperText,
  id,
  className,
  children,
  disabled,
  ...rest
}: Readonly<SelectProps>) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <Field
      id={selectId}
      label={label}
      error={error}
      helper={helperText}
      className={className}
    >
      <div className="relative">
        <select
          id={selectId}
          disabled={disabled}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={describedBy({ id: selectId, error, helper: helperText })}
          className={inputClasses(
            error,
            // aria-disabled: the PERMISSION gate (atoms/PermissionNote.tsx) —
            // the control stays focusable and announced; the caller drops the
            // change handler. Colours are components.md's disabled input row.
            "w-full appearance-none pr-9 cursor-pointer hover:border-border-strong hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-raised aria-disabled:cursor-not-allowed aria-disabled:bg-surface aria-disabled:text-text-subtle aria-disabled:hover:bg-surface",
          )}
          {...rest}
        >
          {children}
        </select>
        <span className="pointer-events-none absolute right-[10px] top-1/2 -translate-y-1/2 text-text-muted">
          <Icon name="chevron-down" size={15} strokeWidth={2} />
        </span>
      </div>
    </Field>
  );
}
