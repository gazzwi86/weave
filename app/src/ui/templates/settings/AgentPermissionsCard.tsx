"use client";

/**
 * AgentPermissionsCard — the "Agent permissions" matrix (Settings → Models &
 * AI, plan §19.4 Phase 2b). NOT a new route: this is a section of the existing
 * models page, self-contained (unlike `PricesCard`/`TiersCard`,
 * which take their data as props from the container) because it owns its own
 * fetch, gate and staging round-trip end to end.
 *
 * A human-only row does NOT block the agent: the agent still does the work
 * and stages an ordinary proposal change, and a person approves it on
 * Versions — there is no separate approvals queue. The copy below says so.
 *
 * Bulk edit is the point (plan §19.4): the checkbox column + "Set selected"
 * bar write one field across every checked row in one save, not a per-row
 * form.
 */
import { useEffect, useReducer } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@ui/atoms/Button";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import { useCanvasDrafts } from "@/app/(workspace)/useCanvasDrafts";
import { useGates } from "@/app/(workspace)/useGates";
import { api } from "@/lib/api/client";
import type { OperationPolicyRow } from "@/lib/schemas/operation-policy";

import {
  diffToChange,
  draftFromRow,
  EMPTY_MATRIX,
  isDirty,
  matrixReducer,
} from "./agentPermissionsDerive";

const NOTE = "agent-permissions-note";

export function AgentPermissionsCard() {
  const { toast } = useToast();
  const gates = useGates();
  const { stageChange } = useCanvasDrafts();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["operation-policies"],
    queryFn: () => api<OperationPolicyRow[]>("/api/v1/operation-policies"),
  });
  const rows = query.data?.data ?? [];
  const [state, dispatch] = useReducer(matrixReducer, EMPTY_MATRIX);

  // Reseed drafts whenever the fetched rows change — including right after a
  // save, so a saved row's dirty state clears without a page reload.
  useEffect(() => {
    if (query.data !== undefined) dispatch({ type: "load", rows: query.data.data });
  }, [query.data]);

  // Falls back to the row's own values (never dirty, never selected-bulk-set)
  // for the one render between the fetch landing and the `load` effect firing.
  const draftOf = (row: OperationPolicyRow) => state.drafts[row.iri] ?? draftFromRow(row);

  const reason = gates.stage;
  const dirtyRows = rows.filter((row) => isDirty(row, draftOf(row)));

  const setSelected = (field: "agentExecutable" | "humanOnly", value: boolean) => {
    dispatch({ type: "setSelectedField", field, value });
  };

  const save = async () => {
    try {
      for (const row of dirtyRows) {
        const change = diffToChange(row, draftOf(row));
        if (change !== null) await stageChange(change);
      }
      await queryClient.invalidateQueries({ queryKey: ["operation-policies"] });
      toast("success", "Agent permissions staged — a Steward reviews them on Versions.");
    } catch {
      toast("error", "Couldn't stage the agent-permission changes.");
    }
  };

  const columns: DataTableColumn<OperationPolicyRow>[] = [
    {
      id: "select",
      width: "36px",
      render: (row) => (
        <input
          type="checkbox"
          aria-label={`Select ${row.label}`}
          checked={state.selected.has(row.iri)}
          onChange={() => {
            dispatch({ type: "toggleSelected", iri: row.iri });
          }}
        />
      ),
    },
    { id: "task", header: "Task", render: (row) => row.label },
    {
      id: "agentExecutable",
      header: "Agent-executable",
      render: (row) => (draftOf(row).agentExecutable === true ? "Yes" : "No"),
    },
    {
      id: "humanOnly",
      header: "Human only",
      render: (row) => (draftOf(row).humanOnly === true ? "Yes" : "No"),
    },
    {
      id: "reason",
      header: "Reason",
      render: (row) => draftOf(row).reason ?? "—",
    },
    {
      id: "escalatesTo",
      header: "Escalates to",
      render: (row) => row.escalatesToLabel ?? "—",
    },
    {
      id: "escalationWindow",
      header: "Window",
      render: (row) => draftOf(row).escalationWindow ?? "—",
    },
  ];

  return (
    <SideCard title="Agent permissions" icon="brain">
      <p className="mb-2 text-sm leading-[1.55] text-text-subtle">
        Which tasks an agent may run unsupervised, and who it escalates to otherwise. A
        human-only task does not block the agent — it still does the work and stages the
        change; a person approves it on Versions.
      </p>
      <PermissionNote id={NOTE} reason={reason} className="mb-2" />
      {state.selected.size > 0 && (
        <div className="mb-2 flex items-center gap-2 text-sm">
          <span>{state.selected.size} selected</span>
          {/* `gated()` alone, never `disabled` beside it: the native attribute wins,
              takes the control out of the tab order, and strands the
              PermissionNote above that `aria-describedby` points at. Button
              swallows the click, so a gated control is inert either way. */}
          <Button
            size="sm"
            {...gated(reason, NOTE)}
            onClick={() => {
              setSelected("agentExecutable", true);
              setSelected("humanOnly", false);
            }}
          >
            Set agent-executable
          </Button>
          <Button
            size="sm"
            {...gated(reason, NOTE)}
            onClick={() => {
              setSelected("agentExecutable", false);
              setSelected("humanOnly", true);
            }}
          >
            Set human only
          </Button>
        </div>
      )}
      <DataTable
        label="Agent permissions"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.iri}
        empty={<p className="text-md text-text-subtle">No tasks yet.</p>}
      />
      <div className="mt-3.5 flex justify-end">
        <Button
          variant="gradient"
          size="md"
          disabled={reason === undefined && dirtyRows.length === 0}
          {...gated(reason, NOTE)}
          onClick={() => void save()}
        >
          Save
        </Button>
      </div>
    </SideCard>
  );
}
