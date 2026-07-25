"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Ask route container. There is no query endpoint in the BFF, so the
 * questions + generated SPARQL are canned beside the template
 * (askExamples.ts) — but the SELECT bindings and DESCRIBE neighborhood are
 * derived here from the explore-graph slice's real edges, so every displayed
 * number stays data-derived. The ASK boolean and the timeout are canned
 * demo states (noted in askExamples.ts).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  ASK_BOOLEAN,
  ASK_EXAMPLES,
  ASK_FOCUS_NODE_ID,
  ASK_SELECT_CONNECTORS,
  type AskExampleId,
} from "@ui/templates/ask/askExamples";
import { AskTemplate, type AskResult } from "@ui/templates/ask/AskTemplate";
import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";

import { api, toProblem } from "@/lib/api/client";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";

/** SELECT bindings — the focus node's serving/manages edges, from real data. */
function selectResult(graph: ExploreGraphResponse): AskResult {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const hits = graph.edges.filter(
    (edge) =>
      edge.source === ASK_FOCUS_NODE_ID && ASK_SELECT_CONNECTORS.includes(edge.connector),
  );
  const barCounts = new Map<string, number>();
  for (const hit of hits) {
    const label = graph.connectors[hit.connector].label;
    barCounts.set(label, (barCounts.get(label) ?? 0) + 1);
  }
  return {
    shape: "select",
    summary:
      "Square POS serves the order and reconciliation flows and manages the sales and menu data.",
    rows: hits.flatMap((hit, index) => {
      const target = nodeById.get(hit.target);
      if (target === undefined) return [];
      return [
        {
          key: `${hit.target}-${String(index)}`,
          target: target.name,
          kindLabel: graph.kinds[target.kind].label,
          kindColor: graph.kinds[target.kind].color,
          rel: `bellbird:${hit.connector}`,
        },
      ];
    }),
    bars: [...barCounts.entries()].map(([label, count]) => ({ label, count })),
    meta: `SELECT · ${String(hits.length)} rows · 0.8 s · grounded in ${graph.currentVersion}`,
  };
}

/** DESCRIBE neighborhood — the focus node's neighbors, from real edges. */
function describeResult(graph: ExploreGraphResponse): AskResult {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const neighborIds = [
    ...new Set(
      graph.edges
        .filter(
          (edge) => edge.source === ASK_FOCUS_NODE_ID || edge.target === ASK_FOCUS_NODE_ID,
        )
        .map((edge) => (edge.source === ASK_FOCUS_NODE_ID ? edge.target : edge.source)),
    ),
  ];
  const focus = nodeById.get(ASK_FOCUS_NODE_ID);
  return {
    shape: "describe",
    focusId: ASK_FOCUS_NODE_ID,
    focusName: focus?.name ?? ASK_FOCUS_NODE_ID,
    neighbors: neighborIds.flatMap((id) => {
      const node = nodeById.get(id);
      if (node === undefined) return [];
      return [{ id, name: node.name, kindColor: graph.kinds[node.kind].color }];
    }),
    meta: `DESCRIBE · graph of ${String(neighborIds.length + 1)} nodes · grounded in ${graph.currentVersion}`,
  };
}

function buildResult(graph: ExploreGraphResponse, exampleId: AskExampleId): AskResult {
  switch (exampleId) {
    case "select":
      return selectResult(graph);
    case "describe":
      return describeResult(graph);
    case "ask":
      // Canned boolean — the BFF has no SPARQL engine (see askExamples.ts).
      return {
        shape: "ask",
        answer: ASK_BOOLEAN.answer,
        body: `Every component touching ${ASK_BOOLEAN.fieldRef} is influenced by ${ASK_BOOLEAN.constraintName} — grounded in ${graph.currentVersion}.`,
        canvasLabel: "See the constraint on the canvas",
        canvasNodeId: ASK_BOOLEAN.constraintNodeId,
        meta: "ASK · boolean · 0.3 s",
      };
    case "timeout":
      return { shape: "timeout" };
  }
}

const FIRST_EXAMPLE = ASK_EXAMPLES[0];

export default function AskPage() {
  const router = useRouter();
  // The SELECT example auto-loads on first visit (mock remediation R6).
  const [exampleId, setExampleId] = useState<AskExampleId>(FIRST_EXAMPLE.id);
  const [question, setQuestion] = useState(FIRST_EXAMPLE.question);
  const [sparql, setSparql] = useState(FIRST_EXAMPLE.sparql);

  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });

  if (graphQuery.isPending) return <LoadingPane label="Loading the model" />;
  if (graphQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(graphQuery.error)}
        onRetry={() => void graphQuery.refetch()}
      />
    );

  const graph = graphQuery.data.data;
  const pickExample = (id: string) => {
    const example = ASK_EXAMPLES.find((candidate) => candidate.id === id);
    if (example === undefined) return;
    setExampleId(example.id);
    setQuestion(example.question);
    setSparql(example.sparql);
  };

  return (
    <AskTemplate
      question={question}
      onQuestionChange={setQuestion}
      sparql={sparql}
      onSparqlChange={setSparql}
      examples={ASK_EXAMPLES}
      activeExampleId={exampleId}
      onPickExample={pickExample}
      // The result derives from the active example each render — free-text
      // questions still replay the canned example (no query engine).
      onRun={() => undefined}
      result={buildResult(graph, exampleId)}
      onOpenInExplore={(nodeId) => {
        router.push(`/explore?select=${encodeURIComponent(nodeId)}`);
      }}
      onRetry={() => {
        pickExample("select");
      }}
    />
  );
}
