"use client";

/*
 * ── CONTAINER HELPER ────────────────────────────────────────────────────────
 * "Add to draft", for both surfaces that offer it (/explore and /entities).
 *
 * A draft is a STAGED PROPOSAL CHANGE, not page state (.SPEC.md §4: one mutation
 * grammar — every change lands on a named-graph branch, is reviewed, then merged,
 * and nothing writes the published graph directly). So this posts to the two
 * routes that already exist, `POST /api/v1/proposals` and
 * `POST /api/v1/proposals/{id}/changes`, and reads the drafts back out of the
 * proposal it staged them on. A reload re-reads them; there is no second store.
 *
 * WHICH PROPOSAL. One long-lived workspace proposal named "Canvas drafts",
 * created on the first draft and reused after that. A per-session or per-user
 * proposal would scatter one review queue across many, and picking whichever
 * proposal happens to be open would put a canvas doodle inside someone else's
 * reviewed change set. The Versions screen merges and publishes it like any
 * other, which is exactly the behaviour a draft should have.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  draftsFrom,
  entityChange,
  relationshipChange,
  type CanvasDrafts,
  type EndpointRef,
  type NodeRef,
} from "@ui/templates/explore/drafts";
import type { NewEntityInput, NewRelationshipInput } from "@ui/templates/explore/types";

import { api } from "@/lib/api/client";
import type { NewChange, Proposal, ProposalsResponse } from "@/lib/schemas/proposals";

/** The one proposal canvas drafts land on. Visible in Versions under this name. */
export const DRAFT_PROPOSAL_NAME = "Canvas drafts";

const DRAFT_PROPOSAL_INTENT =
  "Entities and relationships drafted on the canvas, staged for review.";

export interface CanvasDraftsApi {
  /** Staged-but-unmerged changes, as canvas nodes and edges. */
  drafts: CanvasDrafts;
  /** Resolves when the change is staged; rejects with the RFC 9457 problem. */
  stageEntity: (input: NewEntityInput) => Promise<void>;
  stageRelationship: (
    input: NewRelationshipInput,
    endpoints: readonly EndpointRef[],
    connectorLabel: string,
  ) => Promise<void>;
  /** Stages an entity retraction — no `triples`, the server derives the full
   * MAIN_GRAPH retraction by label match (`store/proposals.ts` `deriveDelta`). */
  stageEntityDelete: (entity: string, kindLabel: string) => Promise<void>;
  /** Stages an arbitrary change verbatim — the escape hatch for callers (e.g. the
   * agent-permissions matrix) that already built their own `NewChange`. */
  stageChange: (change: NewChange) => Promise<void>;
}

async function openDraftProposal(): Promise<string> {
  const created = await api<Proposal>("/api/v1/proposals", {
    method: "POST",
    body: JSON.stringify({ name: DRAFT_PROPOSAL_NAME, intent: DRAFT_PROPOSAL_INTENT }),
  });
  return created.data.id;
}

/**
 * `published` is the graph slice's nodes, or `undefined` while it loads — taken
 * optionally so a caller doesn't spend a `?? []` on it inside a container that is
 * already at the cyclomatic ceiling (.SPEC.md §11).
 */
export function useCanvasDrafts(published?: readonly NodeRef[]): CanvasDraftsApi {
  const queryClient = useQueryClient();
  const proposalsQuery = useQuery({
    queryKey: ["proposals"],
    queryFn: () => api<ProposalsResponse>("/api/v1/proposals"),
  });
  /*
   * ponytail: this only has to bridge the gap between opening the proposal and
   * the list refetching, so two fast clicks don't open two proposals with the
   * same name. Upgrade path if that ever races across tabs: a unique index on
   * the name and a 409 this follows back to the existing row.
   */
  const [openedId, setOpenedId] = useState<string | null>(null);
  const proposal = proposalsQuery.data?.data.proposals.find(
    (p) => p.status !== "merged" && (p.id === openedId || p.name === DRAFT_PROPOSAL_NAME),
  );

  const stage = useMutation({
    mutationFn: async (change: NewChange) => {
      const id = proposal?.id ?? openedId ?? (await openDraftProposal());
      setOpenedId(id);
      await api(`/api/v1/proposals/${id}/changes`, {
        method: "POST",
        body: JSON.stringify(change),
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });

  return {
    drafts: draftsFrom(proposal?.changes ?? [], published ?? []),
    stageEntity: async (input) => {
      await stage.mutateAsync(entityChange(input));
    },
    stageRelationship: async (input, endpoints, connectorLabel) => {
      const change = relationshipChange(input, endpoints, connectorLabel);
      // Both endpoints came out of the drawer's own node list, so `null` means the
      // canvas moved under the form — refuse rather than stage a fact about nothing.
      if (change === null) throw new Error("Both entities must be on the canvas.");
      await stage.mutateAsync(change);
    },
    stageEntityDelete: async (entity, kindLabel) => {
      await stage.mutateAsync({
        entity,
        kind: kindLabel,
        tag: "DEL",
        note: `Deleted “${entity}”.`,
      });
    },
    stageChange: async (change) => {
      await stage.mutateAsync(change);
    },
  };
}
