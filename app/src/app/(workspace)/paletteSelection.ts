/** The New-menu action ids the palette's Actions group shares with Topbar's
 *  "New" menu — both dispatch through this one map, so the two triggers can
 *  never fall out of sync on what "New entity" means. */
export interface PaletteActions {
  push: (href: string) => void;
  openNewProposal: () => void;
  openNewEntity: () => void;
  openNewRelationship: () => void;
  openNewType: () => void;
  openNewRule: () => void;
  openNewTerm: () => void;
}

const NEW_ACTION_OPENERS: Readonly<
  Partial<Record<string, (actions: PaletteActions) => void>>
> = {
  "new-proposal": (a) => {
    a.openNewProposal();
  },
  "new-entity": (a) => {
    a.openNewEntity();
  },
  "new-relationship": (a) => {
    a.openNewRelationship();
  },
  "new-type": (a) => {
    a.openNewType();
  },
  "new-rule": (a) => {
    a.openNewRule();
  },
  "new-term": (a) => {
    a.openNewTerm();
  },
};

/** Palette row ids are `<kind>:<value>` — pages/actions route or trigger a
 *  drawer, entities/kinds each have two rows (one per destination: the
 *  Explore canvas via `?select=`/`?isolateKind=`, or their own screen via
 *  `?select=`), strata and wiki deep-link via `?stratum=`/`?page=`, ask
 *  routes to Explore with the question as a `?ask=` token (AskPanel.tsx's
 *  `useOpenOnToken`). Its own module (not layout.tsx) so it's unit-testable
 *  without pulling WorkspaceChrome — an untested React component — into
 *  coverage/CRAP scoring. */
export function resolvePaletteSelection(id: string, actions: PaletteActions): void {
  const [kind, ...rest] = id.split(":");
  const value = rest.join(":");
  if (kind === "page") {
    actions.push(value);
  } else if (kind === "action") {
    NEW_ACTION_OPENERS[value]?.(actions);
  } else if (kind === "entity") {
    actions.push(`/explore?select=${encodeURIComponent(value)}`);
  } else if (kind === "entity-page") {
    actions.push(`/entities?selected=${encodeURIComponent(value)}`);
  } else if (kind === "kind") {
    actions.push(`/explore?isolateKind=${encodeURIComponent(value)}`);
  } else if (kind === "kind-page") {
    actions.push(`/types?select=${encodeURIComponent(value)}`);
  } else if (kind === "stratum") {
    actions.push(`/explore?stratum=${encodeURIComponent(value)}`);
  } else if (kind === "wiki") {
    actions.push(`/wiki?page=${encodeURIComponent(value)}`);
  } else if (kind === "ask") {
    actions.push(`/explore?ask=${encodeURIComponent(value)}`);
  }
}
