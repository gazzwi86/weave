import { z } from "zod";

import type { Graph } from "./graph.ts";

/** One kind-colored entity chip on a driver's typed link group. */
export const DriverChipSchema = z.object({
  name: z.string(),
  color: z.string().describe("Kind/stratum hue, e.g. var(--color-stratum-data) or a hex"),
});

/** A typed connector group — the actual influences/realizes/dictates edges. */
export const DriverLinkGroupSchema = z.object({
  connector: z
    .string()
    .describe("Humanised connector — dictates / influences / realized by"),
  entities: z.array(DriverChipSchema),
});
export type DriverLinkGroup = z.infer<typeof DriverLinkGroupSchema>;

/**
 * A company-level driver, derived server-side from a `constraint` node and its
 * graph edges. "Driver" = an ambition you chose (loyalty growth); "Constraint"
 * = a rule imposed on you (PCI-DSS, food safety).
 */
export const DriverSchema = z.object({
  id: z.string().describe("Graph node id — for View on canvas"),
  name: z.string(),
  description: z.string().optional(),
  kind: z.enum(["Driver", "Constraint"]),
  linkGroups: z.array(DriverLinkGroupSchema),
  iri: z.string(),
  steward: z.string().optional(),
});
export type Driver = z.infer<typeof DriverSchema>;

/**
 * A measurable goal. Stored raw (node ids, not resolved chips) so the edit
 * drawer can prefill its driver/link selects; the UI resolves ids to chips.
 */
export const GoalSchema = z.object({
  id: z.string(),
  name: z.string(),
  measure: z.string().optional(),
  driver: z.string().optional().describe("Constraint node id, or omitted for none"),
  links: z.array(z.string()).describe("Linked entity node ids"),
});
export type Goal = z.infer<typeof GoalSchema>;

/** Goals & drivers page slice: drivers derived from constraints + raw goals. */
export const DriversResponseSchema = z.object({
  drivers: z.array(DriverSchema),
  goals: z.array(GoalSchema),
});
export type DriversResponse = z.infer<typeof DriversResponseSchema>;

/** Connector → human label: a constraint's outgoing `influences` reads as
 * "dictates"; a driver's as "influences"; everything else uses its own label. */
function humaniseConnector(connector: string, isDriver: boolean, graph: Graph): string {
  if (connector !== "influences")
    return graph.connectors[connector as keyof Graph["connectors"]].label.toLowerCase();
  return isDriver ? "influences" : "dictates";
}

/**
 * Derive the driver cards from the graph's `constraint` nodes and their edges
 * (the mock's buildDrivers): outgoing edges become the dictates/influences
 * groups, incoming `realizes` edges become "realized by". Shared by the BFF
 * handler and the template story so both stay in lockstep with the data.
 */
export function deriveDrivers(graph: Graph): Driver[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const chip = (id: string): DriverChip => {
    const node = byId.get(id);
    return {
      name: node?.name ?? id,
      color: node === undefined ? "var(--text-subtle)" : graph.kinds[node.kind].color,
    };
  };

  return graph.nodes
    .filter((n) => n.kind === "constraint")
    .map((n) => {
      const isDriver = /initiative|growth/i.test(n.name);
      const kind: Driver["kind"] = isDriver ? "Driver" : "Constraint";
      const groups = new Map<string, DriverChip[]>();
      for (const e of graph.edges) {
        if (e.source !== n.id) continue;
        const list = groups.get(e.connector) ?? [];
        list.push(chip(e.target));
        groups.set(e.connector, list);
      }
      const linkGroups: DriverLinkGroup[] = [...groups.entries()].map(
        ([connector, entities]) => ({
          connector: humaniseConnector(connector, isDriver, graph),
          entities,
        }),
      );
      const realizedBy = graph.edges
        .filter((e) => e.target === n.id && e.connector === "realizes")
        .map((e) => chip(e.source));
      if (realizedBy.length > 0)
        linkGroups.push({ connector: "realized by", entities: realizedBy });

      return {
        id: n.id,
        name: n.name,
        description: n.description,
        kind,
        linkGroups,
        iri: n.iri,
        steward: n.updatedBy,
      };
    });
}

type DriverChip = z.infer<typeof DriverChipSchema>;
