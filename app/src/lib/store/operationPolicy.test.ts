// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import { operationPolicies, operationPolicy } from "./operationPolicy";

type Row = {
  iri: string;
  label: string | null;
  agent_executable: boolean | null;
  human_only: boolean | null;
  reason: string | null;
  escalates_to: string | null;
  escalates_to_label: string | null;
  escalation_window: string | null;
};

const ROWS: Row[] = [
  {
    iri: "https://ont.bellbird.coffee/task/make-drink",
    label: "Make drink",
    agent_executable: true,
    human_only: false,
    reason: null,
    escalates_to: null,
    escalates_to_label: null,
    escalation_window: null,
  },
  {
    iri: "https://ont.bellbird.coffee/task/raise-purchase-order",
    label: "Raise purchase order",
    agent_executable: false,
    human_only: true,
    reason: "Commits company money to a supplier",
    escalates_to: "https://ont.bellbird.coffee/actor/founder-gm",
    escalates_to_label: "Founder & GM",
    escalation_window: "PT4H",
  },
  {
    iri: "https://ont.bellbird.coffee/task/prep-food",
    label: "Prep food",
    agent_executable: null,
    human_only: null,
    reason: null,
    escalates_to: null,
    escalates_to_label: null,
    escalation_window: null,
  },
];

function fakeExecutor(rows: Row[]): Executor {
  const query = vi.fn(() => Promise.resolve({ rows }));
  return { query } as unknown as Executor;
}

describe("operationPolicies", () => {
  it("returns every seeded task with policy values or nulls", async () => {
    const x = fakeExecutor(ROWS);
    await expect(operationPolicies(x)).resolves.toEqual([
      {
        iri: "https://ont.bellbird.coffee/task/make-drink",
        label: "Make drink",
        agentExecutable: true,
        humanOnly: false,
        reason: null,
        escalatesTo: null,
        escalatesToLabel: null,
        escalationWindow: null,
      },
      {
        iri: "https://ont.bellbird.coffee/task/raise-purchase-order",
        label: "Raise purchase order",
        agentExecutable: false,
        humanOnly: true,
        reason: "Commits company money to a supplier",
        escalatesTo: "https://ont.bellbird.coffee/actor/founder-gm",
        escalatesToLabel: "Founder & GM",
        escalationWindow: "PT4H",
      },
      {
        iri: "https://ont.bellbird.coffee/task/prep-food",
        label: "Prep food",
        agentExecutable: null,
        humanOnly: null,
        reason: null,
        escalatesTo: null,
        escalatesToLabel: null,
        escalationWindow: null,
      },
    ]);
  });
});

describe("operationPolicy", () => {
  it("returns null for an iri that is not a task", async () => {
    const x = fakeExecutor(ROWS);
    await expect(
      operationPolicy("https://ont.bellbird.coffee/component/pos", x),
    ).resolves.toBeNull();
  });

  it("finds one task's policy by iri", async () => {
    const x = fakeExecutor(ROWS);
    await expect(
      operationPolicy("https://ont.bellbird.coffee/task/make-drink", x),
    ).resolves.toEqual({
      iri: "https://ont.bellbird.coffee/task/make-drink",
      label: "Make drink",
      agentExecutable: true,
      humanOnly: false,
      reason: null,
      escalatesTo: null,
      escalatesToLabel: null,
      escalationWindow: null,
    });
  });
});
