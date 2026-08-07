"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import { useGates } from "@/app/(workspace)/useGates";
import { api } from "@/lib/api/client";
import type {
  CompetencyQuestionsResponse,
  NewCompetencyQuestion,
  RunCompetencyQuestionsResponse,
  SavedCompetencyQuestion,
  UpdateCompetencyQuestion,
} from "@/lib/schemas/competency";

import { answeredScore, failuresFirst } from "./questionsDerive";
import { QuestionDrawer, type QuestionDrawerSeed } from "./QuestionDrawer";

const QUESTIONS_KEY = ["competency-questions"];
const RUN_KEY = ["competency-run"];

function rowLabel(r: { passed: boolean; inert: boolean }): "pass" | "inert" | "failing" {
  if (r.passed) return "pass";
  return r.inert ? "inert" : "failing";
}

/**
 * QuestionsPanel — the Rules → Questions tab (Phase 3b task 4,
 * §16.2/§8.6). Answers "is my model
 * finished?": the "answers N of M" score is the largest number on the tab,
 * then a failures-first list, each row naming its gap in one line with a Fix
 * link to the screen that closes it. There is no answer box — a question is
 * answered by running its SPARQL, never by typing at it.
 *
 * Self-fetching, same shape as `AgentPermissionsCard` (Settings → Models):
 * its own `useQuery`/`api()` round-trip rather than props from a container.
 * `AxiomsTemplate.tsx`'s tab props stop at `statements`/`checks` and
 * threading a third data source through it plus its container is out of this
 * task's scope (non-goal: don't touch AxiomsTemplate.tsx from here).
 */
export function QuestionsPanel() {
  const { toast } = useToast();
  /*
   * This panel fetches its own slice rather than taking props, so unlike the
   * Statements and Checks tabs it inherits no `editGate` from the template and
   * has to ask for one. It did not, so a Reader saw a live "New question" and
   * "Run all" ran a model call for a role that may not author anything.
   */
  const gates = useGates();
  const reason = gates.shape;
  const noteId = "questions-panel-note";
  const queryClient = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [seed, setSeed] = useState<QuestionDrawerSeed | null>(null);

  const questionsQuery = useQuery({
    queryKey: QUESTIONS_KEY,
    queryFn: () => api<CompetencyQuestionsResponse>("/api/v1/competency-questions"),
  });
  const runQuery = useQuery({
    queryKey: RUN_KEY,
    queryFn: () =>
      api<RunCompetencyQuestionsResponse>("/api/v1/competency-questions/run", {
        method: "POST",
      }),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: QUESTIONS_KEY });
    await queryClient.invalidateQueries({ queryKey: RUN_KEY });
  };

  const openNew = () => {
    setSeed(null);
    setDrawerOpen(true);
  };
  const openEdit = (q: SavedCompetencyQuestion) => {
    setSeed({
      id: q.id,
      question: q.question,
      sparql: q.sparql,
      expectKind: q.expectKind,
      expectValue: q.expectValue,
      source: q.source,
      enabled: q.enabled,
    });
    setDrawerOpen(true);
  };

  const afterSave = async (verdict: SavedCompetencyQuestion) => {
    setDrawerOpen(false);
    toast(
      verdict.enforceable ? "success" : "info",
      verdict.enforceable
        ? "Question saved."
        : `Saved as inert — no ${verdict.inertReason ?? "term it needs"} exists yet. It starts working the day that term exists.`,
    );
    await refresh();
  };

  const create = async (form: NewCompetencyQuestion) => {
    try {
      const res = await api<SavedCompetencyQuestion>("/api/v1/competency-questions", {
        method: "POST",
        body: JSON.stringify(form),
      });
      await afterSave(res.data);
    } catch {
      toast("error", "Could not save the question.");
    }
  };

  const save = async (id: string, patch: UpdateCompetencyQuestion) => {
    try {
      const res = await api<SavedCompetencyQuestion>(
        `/api/v1/competency-questions/${id}`,
        { method: "PATCH", body: JSON.stringify(patch) },
      );
      await afterSave(res.data);
    } catch {
      toast("error", "Could not save the question.");
    }
  };

  const remove = async (q: SavedCompetencyQuestion) => {
    try {
      await api(`/api/v1/competency-questions/${q.id}`, { method: "DELETE" });
      toast("success", "Question deleted.");
      await refresh();
    } catch {
      toast("error", "Could not delete the question.");
    }
  };

  if (questionsQuery.data === undefined) {
    return (
      <EmptyState icon="shield" title="Loading questions…">
        Fetching the saved competency questions.
      </EmptyState>
    );
  }

  const questions = questionsQuery.data.data.questions;
  const results = runQuery.data?.data.results ?? [];
  const score = answeredScore(results);
  const ordered = failuresFirst(results);
  const byId = new Map(questions.map((q) => [q.id, q]));

  return (
    <div>
      <div className="mb-5 flex items-end justify-between gap-4 rounded-lg border border-border bg-surface px-5 py-4">
        <div>
          <div className="font-mono text-[44px] font-bold leading-none text-text">
            {score.passed}
            <span className="text-text-subtle"> / {score.total}</span>
          </div>
          <div className="mt-1.5 text-sm text-text-subtle">
            competency questions answered — is my model finished?
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="line" size="md" {...gated(reason, noteId)} onClick={openNew}>
            <Icon name="tag" size={14} /> New question
          </Button>
          <Button
            variant="gradient"
            size="md"
            // Only a real in-flight disable, never the gate: `gated()` carries that.
            disabled={reason === undefined && runQuery.isFetching}
            {...gated(reason, noteId)}
            onClick={() => void runQuery.refetch()}
          >
            <Icon name="zap" size={14} /> {runQuery.isFetching ? "Running…" : "Run all"}
          </Button>
        </div>
      </div>
      <PermissionNote id={noteId} reason={reason} className="mb-3" />

      {ordered.length === 0 ? (
        <EmptyState icon="shield" title="No competency questions yet">
          Add one to start tracking whether the model answers it.
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          {ordered.map((r) => {
            const q = byId.get(r.id);
            const label = rowLabel(r);
            return (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 border-b border-border-soft px-4 py-3 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={cx(
                        "rounded-full px-2 py-0.5 text-2xs font-semibold uppercase tracking-[.04em]",
                        label === "pass" && "bg-success/15 text-success",
                        label === "inert" && "bg-overlay text-text-subtle",
                        label === "failing" && "bg-danger/15 text-danger",
                      )}
                    >
                      {label}
                    </span>
                    <span className="truncate text-sm text-text">{r.question}</span>
                  </div>
                  {!r.passed && (
                    <div className="mt-1 truncate text-xs text-text-subtle">
                      {r.inert ? r.got : `Ran, expected ${r.expected} — got ${r.got}.`}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!r.passed && (
                    <Link
                      href={r.inert ? "/types" : "/explore"}
                      className="rounded-md border border-border-strong px-3 py-1 text-sm text-text-muted hover:border-accent hover:text-text"
                    >
                      {r.inert ? "Add the term" : "Inspect the data"}
                    </Link>
                  )}
                  {q !== undefined && (
                    <>
                      <Button
                        variant="line"
                        size="sm"
                        onClick={() => {
                          openEdit(q);
                        }}
                      >
                        Edit
                      </Button>
                      <Button variant="line" size="sm" onClick={() => void remove(q)}>
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <QuestionDrawer
        open={drawerOpen}
        seed={seed}
        onClose={() => {
          setDrawerOpen(false);
        }}
        onCreate={(form) => void create(form)}
        onSave={(id, patch) => void save(id, patch)}
      />
    </div>
  );
}
