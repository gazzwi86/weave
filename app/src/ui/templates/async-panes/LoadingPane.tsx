import { Spinner } from "@ui/atoms/Spinner";

/** Centered body-area loading state for a route while its BFF query is in flight. */
export function LoadingPane({ label = "Loading" }: Readonly<{ label?: string }>) {
  return (
    <div className="flex h-full items-center justify-center bg-bg">
      <div className="flex items-center gap-2.5 text-md text-text-muted">
        <Spinner size={18} label={label} />
        {label}…
      </div>
    </div>
  );
}
