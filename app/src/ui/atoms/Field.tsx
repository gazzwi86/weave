import type { ReactNode } from "react";

import { cx } from "./cx";

/**
 * Field — shared label/error/helper shell for TextInput/Select/TextArea
 * (the mock's `.field` + `.hint` + `.ferr`). Not a public atom on its own.
 */
export interface FieldProps {
  id: string;
  label?: string;
  error?: string;
  helper?: string;
  className?: string;
  children: ReactNode;
}

/** id of the element `aria-describedby` should point at, if any. */
export function describedBy({
  id,
  error,
  helper,
}: Readonly<Pick<FieldProps, "id" | "error" | "helper">>): string | undefined {
  if (error !== undefined) return `${id}-err`;
  if (helper !== undefined) return `${id}-help`;
  return undefined;
}

/** The mock's `.field input/select/textarea` styling incl. `.invalid`. */
export function inputClasses(error: string | undefined, extra?: string): string {
  return cx(
    "bg-raised border rounded-md px-[11px] py-[9px] text-md text-text font-[inherit] outline-none",
    "transition-[border-color,box-shadow] duration-150 placeholder:text-text-subtle",
    error === undefined
      ? "border-border-strong focus:border-accent focus:shadow-[0_0_0_3px_rgb(34_211_238/0.12)]"
      : "border-danger shadow-[0_0_0_3px_rgb(239_68_68/0.12)]",
    extra,
  );
}

export function Field({
  id,
  label,
  error,
  helper,
  className,
  children,
}: Readonly<FieldProps>) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      {label !== undefined && (
        <label htmlFor={id} className="text-sm font-semibold text-text-muted">
          {label}
        </label>
      )}
      {children}
      {error !== undefined && (
        <span id={`${id}-err`} className="text-[12px] text-danger">
          {error}
        </span>
      )}
      {helper !== undefined && error === undefined && (
        <span id={`${id}-help`} className="text-[12px] text-text-subtle">
          {helper}
        </span>
      )}
    </div>
  );
}
