"use client";

import { useState, type JSX } from "react";

import { Button } from "@ui/atoms/Button";
import { Select } from "@ui/atoms/select/Select";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import type {
  ConnectorMeta,
  KindMeta,
  StratumMeta,
} from "@ui/organisms/graph-canvas/model";

import type { ExploreNode, NewRelationshipInput } from "./types";

/**
 * RelationshipDrawer — "New relationship" as a right-hand drawer: source*,
 * typed connector (with its plain-language hint) and target*, both entity
 * selects grouped by stratum. The inspector's "Add relationship" prefills
 * the source with the selected node.
 */
export interface RelationshipDrawerProps {
  open: boolean;
  nodes: readonly ExploreNode[];
  strata: Readonly<Record<string, StratumMeta>>;
  kinds: Readonly<Record<string, KindMeta>>;
  connectors: Readonly<Record<string, ConnectorMeta>>;
  initialSource?: string;
  onClose: () => void;
  onSave: (input: NewRelationshipInput) => void;
}

function EntityOptions({
  nodes,
  strata,
  kinds,
}: Readonly<{
  nodes: readonly ExploreNode[];
  strata: Readonly<Record<string, StratumMeta>>;
  kinds: Readonly<Record<string, KindMeta>>;
}>): JSX.Element {
  const kindMap = new Map(Object.entries(kinds));
  return (
    <>
      {Object.entries(strata).map(([stratumId, stratum]) => (
        <optgroup key={stratumId} label={stratum.label}>
          {nodes
            .filter((n) => kindMap.get(n.kind)?.stratum === stratumId)
            .map((n) => (
              <option key={n.id} value={n.id}>
                {n.name} ({kindMap.get(n.kind)?.label ?? n.kind})
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

export function RelationshipDrawer({
  open,
  nodes,
  strata,
  kinds,
  connectors,
  initialSource,
  onClose,
  onSave,
}: Readonly<RelationshipDrawerProps>) {
  const connectorIds = Object.keys(connectors);
  const [source, setSource] = useState(initialSource ?? "");
  const [connector, setConnector] = useState(connectorIds.at(0) ?? "");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  const hint = new Map(Object.entries(connectors)).get(connector)?.description;

  const save = () => {
    if (source === "" || target === "" || source === target) {
      setError("Pick two different entities to connect.");
      return;
    }
    onSave({ source, connector, target });
  };

  return (
    <Drawer
      open={open}
      title="New relationship"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" size="md" onClick={save}>
            Add to draft
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label="Source *"
          value={source}
          error={error}
          onChange={(event) => {
            setSource(event.target.value);
          }}
        >
          <option value="">Pick an entity…</option>
          <EntityOptions nodes={nodes} strata={strata} kinds={kinds} />
        </Select>
        <Select
          label="Connector type"
          value={connector}
          helperText={hint}
          onChange={(event) => {
            setConnector(event.target.value);
          }}
        >
          {Object.entries(connectors).map(([id, meta]) => (
            <option key={id} value={id}>
              {meta.label}
            </option>
          ))}
        </Select>
        <Select
          label="Target *"
          value={target}
          onChange={(event) => {
            setTarget(event.target.value);
          }}
        >
          <option value="">Pick an entity…</option>
          <EntityOptions nodes={nodes} strata={strata} kinds={kinds} />
        </Select>
      </div>
    </Drawer>
  );
}
