"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Ask route container. The SPARQL pane is REAL: Run POSTs the editor's text to
 * /api/v1/query, which executes it on the read-only SPARQL path (.SPEC.md §7)
 * and answers with a shape-tagged result. Nothing on this screen is canned —
 * the examples are starting points that the store actually runs.
 *
 * The plain-language box POSTs to /api/v1/ask (NL→SPARQL, P5): the generated
 * query lands in the editor — inspectable, re-runnable — and the result renders
 * through the same pane. The explore-graph slice is fetched only to turn IRIs in
 * a result back into canvas entities, so a cell can pivot into Explore.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { AskActivity } from "@ui/templates/ask/AskTemplate";
import { ASK_EXAMPLES, type AskExampleId } from "@ui/templates/ask/askExamples";
import { AskTemplate } from "@ui/templates/ask/AskTemplate";
import { withKeyGate } from "@ui/templates/permissions";

import { api, toProblem } from "@/lib/api/client";
import { ask as askStream } from "@/lib/api/sse-client";
import type { AskPhaseEvent, AskTokenEvent, AskToolEvent } from "@/lib/schemas/ask";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { ModelsConfig } from "@/lib/schemas/models";
import type { QueryResponse } from "@/lib/schemas/query";

import { useAiKeyMissing, useGates } from "../useGates";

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
  const [askNote, setAskNote] = useState<string | undefined>(undefined);

  // Secondary: the page works without it, cells just render raw IRIs.
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });

  // Real-event-driven progress for the streaming generate → run → repair loop
  // — see AskTemplate's `askActivityLabel` doc for why nothing here is a
  // timer-invented state. `askAttemptRef` resets the token buffer exactly
  // when the contract says a fresh generation started: a `phase` with a new
  // `attempt`.
  const [askPhase, setAskPhase] = useState<AskPhaseEvent | undefined>(undefined);
  const [askTokenKind, setAskTokenKind] = useState<AskTokenEvent["kind"] | undefined>(
    undefined,
  );
  const [askPreview, setAskPreview] = useState("");
  // The live tool step. Kept as ONE event rather than a list: the surface shows
  // what is happening now, and the transcript of what was looked up belongs to
  // the generated query, which is already inspectable.
  const [askTool, setAskTool] = useState<AskToolEvent | undefined>(undefined);
  const [askStartedAt, setAskStartedAt] = useState<number | undefined>(undefined);
  const [askElapsedMs, setAskElapsedMs] = useState(0);
  const askAttemptRef = useRef<number | undefined>(undefined);

  // Ticks only while a question is streaming, purely to display "how long has
  // this been running" — it never decides which activity label shows.
  useEffect(() => {
    if (askStartedAt === undefined) return;
    const id = setInterval(() => {
      setAskElapsedMs(Date.now() - askStartedAt);
    }, 250);
    return () => {
      clearInterval(id);
    };
  }, [askStartedAt]);

  // Both nl2sparql prompts (prompts/nl2sparql.*.md) run on the 'fast' tier —
  // the ledger (Settings → Models) is the only thing that knows which model
  // currently serves it. Secondary: the activity indicator just omits the
  // model name if this hasn't loaded yet.
  const modelsConfigQuery = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });
  const answeringModel = modelsConfigQuery.data?.data.tiers.fast.selected ?? undefined;

  // .SPEC.md §7 connect-key state: no connected provider → the AI half is paused.
  const keyMissing = useAiKeyMissing();
  const aiDisabled = keyMissing === true;
  // Role has no capability that blocks asking today, so this is just the key
  // reason — see permissions.ts's Capability["ask"] doc comment.
  const gates = withKeyGate(useGates(), "ask", keyMissing);

  const run = useMutation({
    mutationFn: (query: string) =>
      api<QueryResponse>("/api/v1/query", {
        method: "POST",
        body: JSON.stringify({ sparql: query }),
      }),
    onSuccess: () => {
      setAskNote(undefined);
    },
  });

  // NL→SPARQL: the generated query replaces the editor's text, so what the
  // result answers is always visible and re-runnable (§5 "inspectable").
  // `onPhase`/`onToken` feed the activity indicator (AskTemplate's
  // `AskActivity`) — `askStream`'s resolved value is still the only thing
  // that ever lands in the editor or the result pane; the streamed text is
  // progress, not the query (see AskActivity's doc comment).
  const ask = useMutation({
    mutationFn: (q: string) =>
      askStream(q, {
        onPhase: (phase) => {
          setAskPhase(phase);
          if (askAttemptRef.current !== phase.attempt) {
            askAttemptRef.current = phase.attempt;
            setAskPreview("");
            setAskTokenKind(undefined);
            setAskTool(undefined);
          }
        },
        onToken: (token) => {
          setAskTokenKind(token.kind);
          if (token.kind === "text") setAskPreview((prev) => prev + token.text);
        },
        // `result` clears rather than lingers: the lookup is over, and leaving
        // its label up would outrank the tokens that come next (AskActivity's
        // `tool` doc).
        onTool: (tool) => {
          setAskTool(tool.phase === "result" ? undefined : tool);
        },
      }),
    onMutate: () => {
      askAttemptRef.current = undefined;
      setAskPhase(undefined);
      setAskPreview("");
      setAskTokenKind(undefined);
      setAskTool(undefined);
      setAskStartedAt(Date.now());
      setAskElapsedMs(0);
    },
    onSuccess: (data) => {
      setSparql(data.sparql);
      setAskNote(data.note);
    },
    onSettled: () => {
      setAskStartedAt(undefined);
    },
  });

  const activity: AskActivity | undefined = ask.isPending
    ? {
        phase: askPhase,
        tokenKind: askTokenKind,
        tool: askTool,
        preview: askPreview,
        elapsedMs: askElapsedMs,
        model: answeringModel,
      }
    : undefined;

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
    setAskNote(undefined);
    run.mutate(example.sparql);
  };

  // The freshest of the two mutations owns the result pane.
  const askIsLatest =
    ask.data !== undefined &&
    (run.submittedAt === 0 || ask.submittedAt > run.submittedAt);
  const result = askIsLatest ? ask.data.result : run.data?.data;
  const runProblem = run.isError ? toProblem(run.error) : undefined;
  const problem = ask.isError ? toProblem(ask.error) : runProblem;

  return (
    <AskTemplate
      question={question}
      onQuestionChange={setQuestion}
      onAskQuestion={() => {
        if (question.trim() !== "" && !ask.isPending) ask.mutate(question);
      }}
      asking={ask.isPending}
      activity={activity}
      askNote={askNote}
      aiDisabled={aiDisabled}
      onConnectKey={() => {
        router.push("/settings/models");
      }}
      gates={gates}
      sparql={sparql}
      onSparqlChange={setSparql}
      onRun={() => {
        run.mutate(sparql);
      }}
      running={run.isPending || ask.isPending}
      result={result}
      error={problem}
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
