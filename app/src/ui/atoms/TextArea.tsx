import { useId } from "react";
import type { TextareaHTMLAttributes } from "react";

import { Field, describedBy, inputClasses } from "./Field";

/** TextArea — the mock's `.field textarea` (resizable, 72px min height). */
export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export function TextArea({
  label,
  error,
  helperText,
  id,
  className,
  ...rest
}: Readonly<TextAreaProps>) {
  const autoId = useId();
  const areaId = id ?? autoId;
  return (
    <Field
      id={areaId}
      label={label}
      error={error}
      helper={helperText}
      className={className}
    >
      <textarea
        id={areaId}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={describedBy({ id: areaId, error, helper: helperText })}
        className={inputClasses(error, "resize-y min-h-[72px]")}
        {...rest}
      />
    </Field>
  );
}
