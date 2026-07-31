/*
 * Shared step list for FirstRunTemplate's two call sites — Overview
 * (app/src/app/(workspace)/overview/page.tsx) and Explore
 * (app/src/app/(workspace)/explore/page.tsx). Same component, same three ways
 * in (council review item 22); only where "Add the first entity by hand"
 * lands differs, since a container already showing FirstRunTemplate on
 * Explore can't route to `/explore` to escape it — see `onManualAction`.
 */
import type { FirstRunStep } from "@ui/templates/first-run/FirstRunTemplate";
import { withKeyGate, type Gates } from "@ui/templates/permissions";

export function firstRunSteps(args: {
  push: (href: string) => void;
  gates: Gates;
  keyMissing: boolean | undefined;
  /** Defaults to navigating to Explore. Explore's own container overrides
   *  this to dismiss its FirstRunTemplate locally instead — routing to
   *  `/explore` from Explore would just re-render the same empty guard. */
  onManualAction?: () => void;
}): readonly FirstRunStep[] {
  const { push, gates, keyMissing, onManualAction } = args;
  return [
    {
      id: "import",
      icon: "upload",
      title: "Import a document you already have",
      body: "A price list, a policy, an export. Weave reads it and proposes typed entities with the source passage beside each one — staged, never applied.",
      action: "Open Import",
      // Not gated: opening Import works with no key — the upload itself is
      // real, non-AI work, same judgement as the page's own gate (import/page.tsx).
      onAction: () => {
        push("/import");
      },
    },
    {
      id: "interview",
      icon: "msg",
      title: "Interview someone who knows the work",
      body: "A ~15-minute AI-run session with an expert turns what only they know into staged claims, each linked to the words it came from.",
      action: "Open Interviews",
      // Gated: starting a session does nothing at all without a key
      // (POST /api/v1/interviews/sessions 400s immediately) — role reason
      // wins if `gates.interview` is already set.
      gateReason: withKeyGate(gates, "interview", keyMissing).interview,
      onAction: () => {
        push("/interviews");
      },
    },
    {
      id: "manual",
      icon: "graph",
      title: "Add the first entity by hand",
      body: "Start on the canvas with one thing you care about — a system, a team, a process — and draw what it touches. No model key needed.",
      action: "Open Explore",
      onAction:
        onManualAction ??
        (() => {
          push("/explore");
        }),
    },
  ];
}
