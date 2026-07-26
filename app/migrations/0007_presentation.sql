-- Presentation state leaves the quad store.
--
-- Gate 3 called the seeded graph "UI state wearing ontology clothing" and the
-- pre-P5 council put a number on it: of 928 quads, 139 were canvas coordinates,
-- hex colours and SVG marker config (canvasX 43, canvasY 43, color 17, shape 17,
-- weight 8, markerEnd 6, dash 3, markerStart 2) against 60 domain relationships.
-- None of it is a fact about the business; all of it is a fact about how one
-- renderer draws the business. It belongs in a table.
--
-- The API contract does not move: `x`/`y` on a node, `color`/`shape` on a kind and
-- `dash`/`markerStart`/`markerEnd`/`weight` on a connector are all still in the
-- response, assembled by src/lib/store/triples.ts from a LEFT JOIN against this
-- table instead of from the subject pivot. public/openapi.json is byte-identical.
--
-- ponytail: one narrow key/value table, not a column per property and not one
-- table per subject kind. The three subject kinds share no attributes, the whole
-- set is ~150 rows, and the read path wants exactly one `jsonb_object_agg` to slot
-- into where `subj.v` used to be. Ceiling: no types and no per-key constraints —
-- a bad `x` surfaces as a cast error in the pivot, not a rejected write. Upgrade
-- path if presentation grows beyond a renderer's own defaults: typed columns per
-- subject kind, which is the same migration written three times instead of once.
--
-- ponytail: no graph/branch column. A proposal branch holds a delta, and no
-- branch renders on the canvas today (docs/risks.md item 7 — branch graphs are
-- empty). Upgrade path when branches render: add `graph_id` + a fallback to main.
CREATE TABLE presentation (
  iri   TEXT NOT NULL, -- subject IRI: an entity, a kind class, or a connector property
  key   TEXT NOT NULL, -- 'x' | 'y' | 'color' | 'shape' | 'dash' | 'markerStart' | 'markerEnd' | 'weight'
  value TEXT NOT NULL,
  PRIMARY KEY (iri, key)
);

-- Converge an already-seeded database rather than requiring --reset.
--
-- The delete is written the way src/lib/db/quads.ts writes one — quad row and
-- change_log row in a single statement — because a quad removed without its
-- change_log row stays in every oxigraph process forever: the projection only ever
-- replays `version >` the watermark, so an unlogged delete is invisible to it.
WITH pres AS (
  SELECT id FROM term
  WHERE kind = 0 AND lexical IN (
    'https://weave.io/ontology/canvasX',
    'https://weave.io/ontology/canvasY',
    'https://weave.io/ontology/color',
    'https://weave.io/ontology/shape',
    'https://weave.io/ontology/dash',
    'https://weave.io/ontology/markerStart',
    'https://weave.io/ontology/markerEnd',
    'https://weave.io/ontology/weight'
  )
), del AS (
  DELETE FROM quad q USING pres WHERE q.p = pres.id
  RETURNING q.g, q.s, q.p, q.o
)
INSERT INTO change_log (op, g, s, p, o) SELECT 1, g, s, p, o FROM del;
