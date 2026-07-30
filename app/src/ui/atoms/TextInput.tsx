import { useId } from "react";
import type { InputHTMLAttributes } from "react";

import { Field, describedBy, inputClasses } from "./Field";

/** TextInput — the mock's `.field` text input with label, error and hint. */
export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export function TextInput({
  label,
  error,
  helperText,
  id,
  className,
  ...rest
}: Readonly<TextInputProps>) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field
      id={inputId}
      label={label}
      error={error}
      helper={helperText}
      className={className}
    >
      <input
        id={inputId}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={describedBy({ id: inputId, error, helper: helperText })}
        className={inputClasses(error)}
        {...rest}
      />
    </Field>
  );
}
