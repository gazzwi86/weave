import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";

import type { ModelsConfig } from "@/lib/schemas/models";

/**
 * ConnectKeyNotice — the "connect a key" degraded state .SPEC.md §7 promises:
 * "with no key, read/explore/query and manual + SHACL-form proposal writes work;
 * AI surfaces show a connect-key state". Council review item 21 found no such
 * string anywhere, so an install whose owner had not brought a key would see AI
 * surfaces that merely looked broken.
 *
 * The point of the copy is that only the AI half is paused: a workspace with no
 * key is a usable workspace, not a dead one, and saying which half still works is
 * the difference between "deliberate" and "broken".
 */
export interface ConnectKeyNoticeProps {
  /** What the AI on THIS surface would have done, e.g. "extract from documents". */
  surface: string;
  onConnectKey?: () => void;
  className?: string;
}

/**
 * BYO-key: AI is available when at least one provider actually holds a working
 * key. `invalid-key` and `available` (a provider we support but nobody configured)
 * are both "no", which is why this is not `providers.length > 0`.
 */
export function aiConfigured(providers: ModelsConfig["providers"]): boolean {
  return providers.some((provider) => provider.status === "connected");
}

export function ConnectKeyNotice({
  surface,
  onConnectKey,
  className,
}: Readonly<ConnectKeyNoticeProps>) {
  return (
    <section
      aria-labelledby="connect-key-title"
      className={`flex items-start gap-3 rounded-lg border border-warn/40 bg-warn/10 p-3.5 ${className ?? ""}`}
    >
      <span className="mt-0.5 text-warn" aria-hidden>
        <Icon name="zap" size={15} />
      </span>
      <div className="flex-1 text-md leading-relaxed text-text-muted">
        <b id="connect-key-title" className="block text-text">
          Connect a model key to {surface}
        </b>
        Weave is BYO-key, and this workspace has none connected yet, so the AI half is
        paused. Reading, exploring, querying the model and writing proposals by hand all
        keep working — and nothing AI proposes is ever merged without a human anyway.
      </div>
      {onConnectKey !== undefined && (
        <Button variant="gradient" size="sm" onClick={onConnectKey}>
          Connect a key
        </Button>
      )}
    </section>
  );
}
