"use client";

import { useEffect, useRef } from "react";

/**
 * Opens a drawer/panel when `token` changes to a new defined value — the
 * convention every global "New" control uses (`?newEntity=`, `?newProposal=`,
 * `?ask=`…): the Topbar/palette live outside the template's tree (siblings of
 * the route, not ancestors — see ExploreStatsBridge's old comment for why),
 * so they reach in via a query-param token instead of calling a prop directly.
 * `undefined` on first render seeds the ref, so a token already present on
 * mount (arrived via a fresh navigation) still fires once.
 *
 * `onOpen` is read through a ref, not a dependency — same intent as the two
 * hand-rolled effects this replaces (ExploreTemplate's old `openNewEntityToken` /
 * `openNewRelationshipToken` effects): callers pass a fresh closure each
 * render, and depending on it directly would refire the effect on every
 * unrelated re-render instead of only when the token itself changes. Routing
 * it through a ref (always current, read only inside the effect) satisfies
 * exhaustive-deps honestly instead of suppressing it.
 */
export function useOpenOnToken(
  token: string | undefined,
  onOpen: (token: string) => void,
): void {
  const prev = useRef<string | undefined>(undefined);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);
  useEffect(() => {
    if (token !== undefined && token !== prev.current) {
      prev.current = token;
      onOpenRef.current(token);
    }
  }, [token]);
}
