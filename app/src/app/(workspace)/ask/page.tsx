"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Ask route container. The SPARQL pane is REAL: Run POSTs the editor's text to
 * /api/v1/query, which executes it on the read-only SPARQL path (.SPEC.md §7)
 * and answers with a shape-tagged result. Nothing on this screen is canned —
 * the examples are starting points that the store actually runs.
 *
 * The plain-language box is NOT wired to it: NL→SPARQL translation is a later
 * surface, so submitting a question raises an honest notice instead of quietly
 * doing nothing. The explore-graph slice is fetched only to turn IRIs in a
 * result back into canvas entities, so a cell can pivot into Explore.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ASK_EXAMPLES, type AskExampleId } from "@ui/templates/ask/askExamples";
import { aiConfigured, AskTemplate } from "@ui/templates/ask/AskTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { ModelsConfig } from "@/lib/schemas/models";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { QueryResponse } from "@/lib/schemas/query";

const FIRST_EXAMPLE = ASK_EXAMPLES[0];

/** `bellbird:component/square-pos` (as the graph slice carries it) → the full IRI. */
const BELLBIRD_PREFIX = "https://ont.bellbird.coffee/";

function entityIndex(
  graph: ExploreGraphResponse | undefined,
): Record<string, { id: string; name: string }> {
  if (graph === undefined) return {};
  return Object.fromEntries(
    graph.nodes.map((node) => [
      node.iri.replace(/^bellbird:/, BELLBIRD_PREFIX),
      { id: node.id, name: node.name },
    ]),
  );
}

export default function AskPage() {
  const router = useRouter();
  const [exampleId, setExampleId] = useState<AskExampleId>(FIRST_EXAMPLE.id);
  const [question, setQuestion] = useState("");
  const [sparql, setSparql] = useState(FIRST_EXAMPLE.sparql);
  const [nlNotice, setNlNotice] = useState(false);

  // Secondary: the page works without it, cells just render raw IRIs.
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });

  // .SPEC.md §7 connect-key state: no connected provider → the AI half is paused.
  const modelsQuery = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });
  const aiDisabled =
    modelsQuery.data !== undefined && !aiConfigured(modelsQuery.data.data.providers);

  const run = useMutation({
    mutationFn: (query: string) =>
      api<QueryResponse>("/api/v1/query", {
        method: "POST",
        body: JSON.stringify({ sparql: query }),
      }),
  });

  // The first example runs on arrival, so the surface opens on a real answer
  // rather than an empty pane (mock remediation R6). The ref keeps React 19's
  // double-invoked dev effect from firing it twice.
  const autoRan = useRef(false);
  const { mutate } = run;
  useEffect(() => {
    if (autoRan.current) return;
    autoRan.current = true;
    mutate(FIRST_EXAMPLE.sparql);
  }, [mutate]);

  const pickExample = (id: string) => {
    const example = ASK_EXAMPLES.find((candidate) => candidate.id === id);
    if (example === undefined) return;
    setExampleId(example.id);
    setQuestion(example.question);
    setSparql(example.sparql);
    setNlNotice(false);
    run.mutate(example.sparql);
  };

  return (
    <AskTemplate
      question={question}
      onQuestionChange={setQuestion}
      onAskQuestion={() => {
        setNlNotice(true);
      }}
      nlNotice={nlNotice}
      onDismissNlNotice={() => {
        setNlNotice(false);
      }}
      aiDisabled={aiDisabled}
      onConnectKey={() => {
        router.push("/settings/models");
      }}
      sparql={sparql}
      onSparqlChange={setSparql}
      onRun={() => {
        run.mutate(sparql);
      }}
      running={run.isPending}
      result={run.data?.data}
      error={run.isError ? toProblem(run.error) : undefined}
      examples={ASK_EXAMPLES}
      activeExampleId={exampleId}
      onPickExample={pickExample}
      entityByIri={entityIndex(graphQuery.data?.data)}
      onOpenInExplore={(nodeId) => {
        router.push(`/explore?select=${encodeURIComponent(nodeId)}`);
      }}
    />
  );
}
