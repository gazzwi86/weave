import { z } from "zod";

export const StratumIdSchema = z.enum(["generics", "triggers", "technology", "data"]);
export type StratumId = z.infer<typeof StratumIdSchema>;

export const KindIdSchema = z.enum([
  "goal",
  "driver",
  "constraint",
  "domain",
  "capability",
  "team",
  "actor",
  "product",
  "event",
  "process",
  "task",
  "gateway",
  "location",
  "node",
  "component",
  "func",
  "service",
  "artefact",
  "dataset",
  "field",
  "metric",
]);
export type KindId = z.infer<typeof KindIdSchema>;

/** The six-solid semiotic vocabulary — a type's 3D shape, picked once per type. */
export const SolidIdSchema = z.enum([
  "sphere",
  "cube",
  "cylinder",
  "octa",
  "icosa",
  "tetra",
]);
export type SolidId = z.infer<typeof SolidIdSchema>;

export const ConnectorIdSchema = z.enum([
  "owns",
  "assignment",
  "serving",
  "relates",
  "manages",
  "composed",
  "influences",
  "realizes",
]);
export type ConnectorId = z.infer<typeof ConnectorIdSchema>;

export const StratumSchema = z.object({
  label: z.string(),
  description: z.string(),
});

/** Datatype of a custom property — drives which input the forms render. */
export const PropertyKindSchema = z.enum(["text", "number", "enum", "boolean", "date"]);
export type PropertyKind = z.infer<typeof PropertyKindSchema>;

/** One custom-property definition, attached to a type (the type is the schema). */
export const PropertyDefSchema = z.object({
  key: z.string().describe("Machine key, stored on entity `values`"),
  label: z.string(),
  kind: PropertyKindSchema,
  required: z.boolean(),
  options: z.array(z.string()).optional().describe("Choices for `enum` kind"),
});
export type PropertyDef = z.infer<typeof PropertyDefSchema>;

export const KindSchema = z.object({
  label: z.string(),
  stratum: StratumIdSchema,
  color: z.string().describe("Hex color used on the canvas and legend"),
  shape: z.string().describe("Canvas glyph id (BPMN / ArchiMate flavoured)"),
  solid: SolidIdSchema.describe("3D node solid — shape is type identity"),
  description: z.string(),
  properties: z
    .array(PropertyDefSchema)
    .optional()
    .describe("Custom-property definitions carried by entities of this type"),
  custom: z
    .boolean()
    .optional()
    .describe("True for a workspace-created type — drives the register's Origin pill"),
});
export type Kind = z.infer<typeof KindSchema>;

export const ConnectorSchema = z.object({
  label: z.string(),
  description: z.string(),
  dash: z.string().describe("SVG stroke-dasharray, empty for solid"),
  markerStart: z.string(),
  markerEnd: z.string(),
  weight: z.string(),
});

export const EntityStatusSchema = z.enum(["published", "draft"]);

/** Per-entity SHACL result tally — always derived from the ~1h cached validation
 * report (lib/shacl/cache.ts), never stored (§4: no denormalised counts). */
export const ViolationCountsSchema = z.object({
  violations: z.number().int(),
  warnings: z.number().int(),
});
export type ViolationCounts = z.infer<typeof ViolationCountsSchema>;

/** One `sh:ValidationResult` against a single entity, in the inspector's own shape —
 * everything the steward needs to resolve the fail before hitting Edit. */
export const EntityViolationSchema = z.object({
  severity: z.enum(["violation", "warning", "info"]),
  path: z.string().describe("sh:resultPath"),
  message: z.string().describe("sh:resultMessage, verbatim"),
  sourceShape: z
    .string()
    .describe("sh:sourceShape, the bare shape id (shacl/render.ts's shapeId())"),
});
export type EntityViolation = z.infer<typeof EntityViolationSchema>;

export const GraphNodeSchema = z.object({
  id: z.string(),
  iri: z
    .string()
    .describe("bellbird:<kind>/<slug> — stable across renames of display labels"),
  kind: KindIdSchema,
  name: z.string(),
  x: z.number().describe("Canvas layout x (viewBox 0 0 1240 800)"),
  y: z.number(),
  status: EntityStatusSchema,
  updated: z.string(),
  updatedBy: z.string(),
  domain: z.string(),
  description: z.string().optional(),
  values: z
    .record(z.string(), z.string())
    .optional()
    .describe("Custom-property values, keyed by the type's PropertyDef.key"),
  tags: z
    .array(z.string())
    .optional()
    .describe("Free-form labels (weave:tag), zero to many — Explore filters on them"),
  violations: ViolationCountsSchema.optional().describe(
    "Present on the Entities list slice only — the canvas/explore graph doesn't validate per node",
  ),
});
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z.object({
  source: z.string(),
  target: z.string(),
  connector: ConnectorIdSchema,
  // rationale is the ontology's own "why" — a typed edge carries retrievable
  // justification independent of wiki prose (the ontology used to carry only
  // {source, target, connector}, so all grounding lived in prose). Optional:
  // keep populating on new edges, especially governance/compliance ones.
  rationale: z
    .string()
    .optional()
    .describe(
      "Why this relationship holds — the ontology's own 'why', so the graph carries reasoning, not just the wiki",
    ),
});
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const ModelVersionSchema = z.object({
  id: z.string(),
  publishedAt: z.string(),
  by: z.string(),
  current: z.boolean(),
  /** `POST /api/v1/versions`'s release note — absent on a seeded version, which
   *  carries its note as an authored `tripleDiffs` entry instead (migrations/0018). */
  releaseNote: z.string().optional(),
});
export type ModelVersion = z.infer<typeof ModelVersionSchema>;

export const GraphSchema = z.object({
  currentVersion: z.string(),
  strata: z.record(StratumIdSchema, StratumSchema),
  kinds: z.record(KindIdSchema, KindSchema),
  connectors: z.record(ConnectorIdSchema, ConnectorSchema),
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
  versions: z.array(ModelVersionSchema),
});
export type Graph = z.infer<typeof GraphSchema>;

/** Explore canvas slice: full graph + the KPI-strip numbers, derived server-side. */
export const ExploreGraphResponseSchema = GraphSchema.extend({
  stats: z.object({
    entities: z.number().int(),
    relations: z.number().int(),
    violations: z
      .number()
      .int()
      .describe("Derived from governance rules (sh:Violation fails)"),
    warnings: z.number().int(),
  }),
  // Phase 4 task 6 (axioms-and-reasoner.md §19.7): the reasoner's own x-ray,
  // real quads from `urn:weave:graph:derived` (never merged into `edges`
  // above — that invariant, §7.5, is unchanged), rendered dashed on the
  // canvas. Replaces the mock `inferredEdgesFrom` placeholder.
  derivedEdges: z
    .array(GraphEdgeSchema)
    .describe("The last main-graph derivation run's fired facts, as edges"),
});
export type ExploreGraphResponse = z.infer<typeof ExploreGraphResponseSchema>;

/** One typed relationship as shown in the entity inspector. */
export const EntityRelationSchema = z.object({
  direction: z.enum(["out", "in"]),
  connector: ConnectorIdSchema,
  connectorLabel: z.string(),
  entity: z.object({ id: z.string(), name: z.string(), kind: KindIdSchema }),
});

/** Entity detail slice (Entities page inspector / canvas inspector). */
export const EntityDetailSchema = z.object({
  entity: GraphNodeSchema,
  kind: KindSchema.extend({ id: KindIdSchema }),
  relations: z.array(EntityRelationSchema),
  terms: z.array(
    z.object({ term: z.string(), definition: z.string(), status: z.string() }),
  ),
  wikiPage: z.object({ id: z.string(), title: z.string() }).nullable(),
  violations: z
    .array(EntityViolationSchema)
    .describe("This entity's current SHACL fails — what to fix before Edit"),
});
export type EntityDetail = z.infer<typeof EntityDetailSchema>;

export const EntityListSchema = z.array(GraphNodeSchema);
