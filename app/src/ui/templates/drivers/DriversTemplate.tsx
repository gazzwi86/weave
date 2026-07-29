"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { DriverCard } from "@ui/molecules/goal-card/DriverCard";
import { GoalCard } from "@ui/molecules/goal-card/GoalCard";
import type { EntityRef } from "@ui/molecules/goal-card/chips";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { Driver, Goal } from "@/lib/schemas/drivers";

import { GoalDrawer, type GoalFormValues, type GoalOptionGroup } from "./GoalDrawer";

export interface DriversTemplateProps {
  drivers: readonly Driver[];
  goals: readonly Goal[];
  /** Node id → chip display (name + kind hue) for resolving goal chips. */
  chipRefs: Readonly<Partial<Record<string, EntityRef>>>;
  /** Entities grouped by stratum for the goal links picker. */
  linkGroups: readonly GoalOptionGroup[];
  /** Open a driver entity on the Explore canvas — falls back to a toast. */
  onOpenEntity?: (id: string) => void;
}

/**
 * DriversTemplate — the mock's `#sub-ce-strategy` ("Goals & drivers"):
 * company-level drivers (derived from constraint entities + their graph edges)
 * on the left, a measurable-goals side panel with add/edit/delete on the right.
 * Goals are client-state (mock); the New/Edit form is the aside drawer, delete
 * routes through the danger ConfirmModal (batch3-4).
 */
export function DriversTemplate({
  drivers,
  goals: initialGoals,
  chipRefs,
  linkGroups,
  onOpenEntity,
}: Readonly<DriversTemplateProps>) {
  const { toast } = useToast();
  const [goals, setGoals] = useState<Goal[]>([...initialGoals]);
  // `token` bumps on every open so the keyed GoalDrawer remounts with fresh
  // state (React's reset-with-a-key pattern — no reset effect).
  const [drawer, setDrawer] = useState<{
    open: boolean;
    goal: Goal | null;
    token: number;
  }>({
    open: false,
    goal: null,
    token: 0,
  });
  const [deleting, setDeleting] = useState<Goal | null>(null);

  const openDrawer = (goal: Goal | null) => {
    setDrawer((cur) => ({ open: true, goal, token: cur.token + 1 }));
  };
  const closeDrawer = () => {
    setDrawer((cur) => ({ ...cur, open: false, goal: null }));
  };

  const openEntity =
    onOpenEntity ??
    ((id: string) => {
      toast("info", `Opening ${chipRefs[id]?.name ?? id} on the canvas.`);
    });

  const driverOptions = drivers.map((d) => ({ id: d.id, name: d.name }));

  const goalChips = (goal: Goal): EntityRef[] =>
    [goal.driver, ...goal.links]
      .map((id) => (id === undefined ? undefined : chipRefs[id]))
      .filter((ref): ref is EntityRef => ref !== undefined);

  const saveGoal = (values: GoalFormValues) => {
    const editing = drawer.goal;
    const record: Goal = {
      id: editing?.id ?? `goal-new-${crypto.randomUUID()}`,
      name: values.name,
      measure: values.measure === "" ? undefined : values.measure,
      driver: values.driver === "" ? undefined : values.driver,
      links: values.links,
    };
    setGoals((cur) =>
      editing === null
        ? [...cur, record]
        : cur.map((g) => (g.id === editing.id ? record : g)),
    );
    closeDrawer();
    toast(
      "success",
      editing === null
        ? `Goal “${record.name}” added.`
        : `Goal “${record.name}” updated.`,
    );
  };

  const confirmDelete = () => {
    const goal = deleting;
    if (goal === null) return;
    const index = goals.findIndex((g) => g.id === goal.id);
    setGoals((cur) => cur.filter((g) => g.id !== goal.id));
    setDeleting(null);
    toast("success", `Goal “${goal.name}” deleted.`, {
      actionLabel: "Undo",
      onAction: () => {
        setGoals((cur) => {
          const next = [...cur];
          next.splice(index, 0, goal);
          return next;
        });
        toast("info", `Restored “${goal.name}”.`);
      },
    });
  };

  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-[1140px] px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Goals & drivers"
          sub="Company-level constraints and initiatives — they sit outside the domains and dictate or influence the components, processes and rules beneath them."
        />
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[2fr_1fr]">
          <div className="flex flex-col gap-3">
            {drivers.map((driver) => (
              <DriverCard
                key={driver.id}
                name={driver.name}
                description={driver.description}
                kind={driver.kind}
                linkGroups={driver.linkGroups}
                iri={driver.iri}
                steward={driver.steward}
                onView={() => {
                  openEntity(driver.id);
                }}
                onEdit={() => {
                  toast(
                    "info",
                    `“${driver.name}” is a constraint entity — edit it on the Explore canvas.`,
                  );
                }}
                onDelete={() => {
                  toast(
                    "info",
                    `Removing “${driver.name}” is a model change — stage it as a proposal in Versions & changes.`,
                  );
                }}
              />
            ))}
          </div>

          <div>
            <SideCard
              title="Goals"
              icon="target"
              actions={
                <Button
                  size="sm"
                  onClick={() => {
                    openDrawer(null);
                  }}
                >
                  + New goal
                </Button>
              }
            >
              {goals.length === 0 ? (
                <p className="mt-1.5 text-md text-text-subtle">
                  No goals yet — add one to make the “why” measurable.
                </p>
              ) : (
                goals.map((goal) => (
                  <GoalCard
                    key={goal.id}
                    name={goal.name}
                    measure={goal.measure}
                    links={goalChips(goal)}
                    onEdit={() => {
                      openDrawer(goal);
                    }}
                    onDelete={() => {
                      setDeleting(goal);
                    }}
                  />
                ))
              )}
            </SideCard>
            <SideCard title="Why drivers live here" icon="shield">
              <p className="m-0 text-md leading-relaxed text-text-muted">
                Constraints and drivers are modelled outside Admin, Front of House and
                Kitchen so every domain inherits them. Each card&rsquo;s links are the
                actual <span className="font-mono text-xs">influences</span> /{" "}
                <span className="font-mono text-xs">realizes</span> edges in the graph.
              </p>
            </SideCard>
          </div>
        </div>
      </div>

      <GoalDrawer
        key={drawer.token}
        open={drawer.open}
        goal={drawer.goal}
        driverOptions={driverOptions}
        linkGroups={linkGroups}
        onClose={closeDrawer}
        onSave={saveGoal}
      />
      <ConfirmModal
        open={deleting !== null}
        title={`Delete goal “${deleting?.name ?? ""}”?`}
        body="The linked drivers and entities stay in the model — only the goal is removed."
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onClose={() => {
          setDeleting(null);
        }}
      />
    </main>
  );
}
