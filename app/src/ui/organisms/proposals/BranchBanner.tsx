"use client";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";

/**
 * BranchBanner — the mock's persistent `.branch-banner`: shown while a
 * proposal branch is being viewed; everything edited stays on that branch
 * until it merges. `onExit` returns to main.
 */
export interface BranchBannerProps {
  proposalName: string;
  onExit: () => void;
}

export function BranchBanner({
  proposalName,
  onExit,
}: Readonly<BranchBannerProps>) {
  return (
    <div
      role="status"
      className="mb-4 flex items-center gap-2.5 rounded-lg border border-accent/45 bg-[color-mix(in_srgb,var(--color-accent)_9%,var(--color-surface))] px-3.5 py-2 text-md text-text"
    >
      <span className="text-accent">
        <Icon name="git" size={14} />
      </span>
      <span>
        Viewing proposal: <b className="font-semibold">{proposalName}</b> —
        changes you make here stay on this proposal until it merges.
      </span>
      <Button className="ml-auto h-[26px]" onClick={onExit}>
        Exit
      </Button>
    </div>
  );
}
