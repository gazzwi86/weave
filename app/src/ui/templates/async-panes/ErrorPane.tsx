import { Button } from "@ui/atoms/Button";
import { Pill } from "@ui/atoms/Pill";

import type { Problem } from "@/lib/schemas/common";

/**
 * ErrorPane — body-area failure state rendering the BFF's RFC 9457
 * problem+json details: title, status, occurrence detail, field errors and a
 * chaos indicator when the fault was injected (CHAOS=low|high).
 */
export interface ErrorPaneProps {
  problem: Problem;
  onRetry: () => void;
}

export function ErrorPane({ problem, onRetry }: Readonly<ErrorPaneProps>) {
  return (
    <div className="flex h-full items-center justify-center bg-bg p-8">
      <div role="alert" className="glass flex w-[420px] max-w-full flex-col gap-3 p-6">
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm text-danger">{problem.status}</span>
          <h2 className="flex-1 text-md font-semibold text-text">{problem.title}</h2>
          {problem.chaos === true && <Pill variant="neutral">chaos</Pill>}
        </div>
        {problem.detail !== undefined && (
          <p className="text-md leading-relaxed text-text-muted">{problem.detail}</p>
        )}
        {problem.errors !== undefined && problem.errors.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-text-muted">
            {problem.errors.map((err) => (
              <li key={err.path}>
                <span className="font-mono text-text-subtle">{err.path}</span> —{" "}
                {err.message}
              </li>
            ))}
          </ul>
        )}
        <p className="break-all font-mono text-2xs text-text-subtle">{problem.type}</p>
        <div>
          <Button variant="ghost" size="md" onClick={onRetry}>
            Try again
          </Button>
        </div>
      </div>
    </div>
  );
}
