import type { HTMLAttributes } from "react";

/** Kbd — the mock's `.cmdbar kbd` shortcut hint (⌘K): mono on overlay chip. */
export function Kbd({ className, ...rest }: Readonly<HTMLAttributes<HTMLElement>>) {
  return (
    <kbd
      className={[
        "font-mono text-xs bg-overlay border border-border-strong rounded-sm px-[5px] py-px text-text-muted",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    />
  );
}
