-- ---------------------------------------------------------------------------
-- 0030 — search_chunk gets a writer (§7 "search is one table, one query")
-- ---------------------------------------------------------------------------
-- 0003 created `search_chunk`, its GIN index and its HNSW index, and nothing ever
-- inserted a row. `search` — the MCP tool whose own description says "start here",
-- and the first tool every prompt points a model at — therefore always succeeded
-- and always returned nothing, which is the worst answer an entry point can give:
-- the caller reads `[]` as "the ontology has nothing on this" and falls back to its
-- own weights, having cited the graph. This file makes the table real.
--
-- WHAT IS INDEXED, and why those four things. `search` is how a caller with no IRI
-- gets one, so every row has to lead somewhere the other tools accept:
--   entity  — label + description, keyed by `weave:nodeId`, so a hit hands
--             `get_entity`/`neighborhood` the IRI they need (mcp/store.ts resolves
--             the node id back to its IRI through the same `loadGraph` it already
--             loads). This is the primary job.
--   entity  — one extra chunk per edge RATIONALE, keyed to the edge's `rdf:subject`.
--             §7 names rationale as searchable, and it is the only prose in the graph
--             that says WHY a relation exists — the question a model most often
--             cannot answer from labels. It rides on the source entity rather than
--             taking a `source_kind` of its own, because the useful answer to "why
--             does front-of-house own the POS" is the entity you can then look up.
--   term    — skos:prefLabel + altLabels + definition, for every `skos:Concept`.
--             The glossary is the house vocabulary, so it is exactly what a caller
--             who used the wrong word needs to find, and `glossary_lookup` is the
--             tool that then answers. "Every concept" means the meta-model's own
--             kinds (weave:Driver, weave:Capability &c.) come too: they are SKOS
--             concepts in the same scheme, and store/glossary.ts reads them back as
--             terms on exactly this predicate, so the index agrees with the page.
--   page    — wiki bodies, one chunk per PARAGRAPH. Paragraphs, not whole bodies,
--             because a 900-character page ranks badly against a one-line label and
--             returns a wall of text where a sentence was the answer. `\n\n` is
--             already the page's own unit: store/wiki.ts splits the body on it to
--             render. Headings would be the obvious alternative and 12 of the 16
--             seeded pages have none.
-- Branch-scoped sources (proposal graphs, `urn:weave:graph:derived`, policy graphs)
-- are NOT indexed. Search answers over the published graph; staged, unreviewed text
-- surfacing as a fact is the failure this product exists to prevent.
--
-- WHEN IT IS WRITTEN: in the writing transaction, by trigger. The repo has both
-- patterns and this one is deliberate. The oxigraph projection (src/lib/sparql/sync.ts)
-- is asynchronous and watermarked because oxigraph is a separate WASM store that can
-- fail on its own, so it degrades to stale rather than failing the write. `search_chunk`
-- is a table in the same database as its sources: there is nothing to be stale
-- against and nothing that can fail independently. The stronger argument is the one
-- db/quads.ts already makes about `change_log` — "one statement means they cannot be
-- separated, and there is no caller discipline to forget". An empty `search_chunk` is
-- precisely what forgotten caller discipline looks like, so the writer is put
-- somewhere it cannot be forgotten: no call site, no watermark, no drift.
--
-- ponytail: every write statement recompiles the whole index rather than diffing the
-- rows it touched. Ceiling is the graph fitting comfortably in one recompute (43
-- entities, 16 pages, ~1150 quads today) — the same "load it all, it is small"
-- ceiling store/graph.ts and mcp/store.ts already run on. The `WHERE NOT EXISTS`
-- below means an unchanged row is not even locked, so concurrent writers do not
-- queue behind each other. Upgrade path when the graph outgrows that: give the
-- trigger transition tables (`REFERENCING NEW TABLE`) and scope the sync to the
-- subjects that actually changed.
--
-- NO EMBEDDINGS. `search_chunk.embedding` stays NULL and this file does not pretend
-- otherwise: no embedding provider is wired anywhere in the repo, and inventing one
-- here would be a second unbuilt half of the same feature. The tool description is
-- corrected in the same change to stop claiming semantic search. What a later change
-- needs: an embedding model on the BYO-key path, a job that fills `embedding` where
-- it IS NULL, and the RRF leg added to SEARCH_SQL in src/lib/mcp/store.ts. The
-- `DO UPDATE ... embedding = NULL` below is that change's ally — text that moves
-- invalidates its own vector rather than keeping a confidently wrong one.

-- A glossary term is a searchable source and was not one of 0003's two kinds.
ALTER TABLE search_chunk DROP CONSTRAINT search_chunk_source_kind_check;
ALTER TABLE search_chunk ADD CONSTRAINT search_chunk_source_kind_check
  CHECK (source_kind IN ('entity', 'page', 'term'));

-- The index expressed as a query over its sources. A view rather than SQL buried in
-- a function body: `SELECT * FROM search_source EXCEPT SELECT ... FROM search_chunk`
-- is then a one-line answer to "is the index stale", and the sync below is two plain
-- statements over it.
CREATE VIEW search_source (source_kind, source_id, chunk_ix, text) AS
WITH q AS (
  SELECT st.lexical AS s, pt.lexical AS p, ot.lexical AS o
  FROM quad qd
  JOIN term gt ON gt.id = qd.g AND gt.lexical = 'urn:weave:graph:main'
  JOIN term st ON st.id = qd.s
  JOIN term pt ON pt.id = qd.p
  JOIN term ot ON ot.id = qd.o
),
-- min(o) per subject, not the raw rows: a second rdfs:label on one subject would
-- otherwise fan out into duplicate chunks that the UNIQUE key then rejects.
one AS (
  SELECT s, p, min(o) AS o FROM q GROUP BY s, p
),
node AS (
  SELECT s, o AS id FROM one WHERE p = 'https://weave.io/ontology/nodeId'
),
concept AS (
  SELECT s FROM q
  WHERE p = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type'
    AND o = 'http://www.w3.org/2004/02/skos/core#Concept'
)
-- Entity: what it is called and what it is for.
SELECT 'entity', n.id, 0,
       concat_ws(' — ', lbl.o, cmt.o)
FROM node n
LEFT JOIN one lbl ON lbl.s = n.s AND lbl.p = 'http://www.w3.org/2000/01/rdf-schema#label'
LEFT JOIN one cmt ON cmt.s = n.s AND cmt.p = 'http://www.w3.org/2000/01/rdf-schema#comment'

UNION ALL

-- Entity: why its relations exist. The rationale hangs off the reified statement the
-- seeder writes (store/triples.ts EDGES joins the same shape), whose `rdf:subject` is
-- the entity the chunk is filed under. chunk_ix starts at 1, after the label chunk.
SELECT 'entity', n.id,
       row_number() OVER (PARTITION BY n.id ORDER BY r.s)::int,
       r.o
FROM q r
JOIN one sub ON sub.s = r.s
  AND sub.p = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#subject'
JOIN node n ON n.s = sub.o
WHERE r.p = 'https://weave.io/ontology/rationale'

UNION ALL

-- Term: the house word, its synonyms, and what it means here. `source_id` is the
-- concept's own IRI — something the `sparql` tool resolves, not a display name —
-- abbreviated to the `bellbird:` CURIE the rest of the API speaks where it can be,
-- and left full for the `weave:` meta-model concepts, which have no CURIE form here.
SELECT 'term', replace(c.s, 'https://ont.bellbird.coffee/', 'bellbird:'), 0,
       concat_ws(
         ' — ',
         concat_ws(
           ', ',
           pref.o,
           (SELECT string_agg(a.o, ', ' ORDER BY a.o) FROM q a
            WHERE a.s = c.s AND a.p = 'http://www.w3.org/2004/02/skos/core#altLabel')
         ),
         def.o
       )
FROM concept c
LEFT JOIN one pref ON pref.s = c.s AND pref.p = 'http://www.w3.org/2004/02/skos/core#prefLabel'
LEFT JOIN one def ON def.s = c.s AND def.p = 'http://www.w3.org/2004/02/skos/core#definition'

UNION ALL

-- Page: one chunk per paragraph, `source_id` the path `get_wiki_page` takes.
SELECT 'page', p.path, (para.ord - 1)::int, para.text
FROM wiki_page p
JOIN term g ON g.id = p.graph_id AND g.lexical = 'urn:weave:graph:main'
CROSS JOIN unnest(string_to_array(p.body, E'\n\n')) WITH ORDINALITY AS para(text, ord);

/**
 * Brings `search_chunk` level with `search_source`.
 *
 * The `NOT EXISTS` is not an optimisation, it is the concurrency story: `ON CONFLICT
 * DO UPDATE` locks every conflicting row before it evaluates any WHERE, so without it
 * two transactions writing unrelated corners of the graph would serialise on the
 * whole index. With it, an unchanged chunk is never in the insert set at all.
 *
 * `embedding = NULL` on update is deliberate — see the header. Text that changed has
 * no valid vector, and a stale one would rank a hit by prose nobody wrote.
 */
CREATE FUNCTION search_sync() RETURNS void LANGUAGE sql AS $$
  INSERT INTO search_chunk (source_kind, source_id, chunk_ix, text)
  SELECT s.source_kind, s.source_id, s.chunk_ix, s.text
  FROM search_source s
  WHERE btrim(s.text) <> ''
    AND NOT EXISTS (
      SELECT 1 FROM search_chunk c
      WHERE c.source_kind = s.source_kind
        AND c.source_id = s.source_id
        AND c.chunk_ix = s.chunk_ix
        AND c.text = s.text
    )
  ON CONFLICT (source_kind, source_id, chunk_ix)
  DO UPDATE SET text = EXCLUDED.text, embedding = NULL;

  DELETE FROM search_chunk c
  WHERE NOT EXISTS (
    SELECT 1 FROM search_source s
    WHERE s.source_kind = c.source_kind
      AND s.source_id = c.source_id
      AND s.chunk_ix = c.chunk_ix
      AND btrim(s.text) <> ''
  );
$$;

/**
 * Statement-level, not row-level. `addQuads`/`removeQuads` write a whole batch in one
 * statement (db/quads.ts says why), and the seeder writes its 1148 quads in one call,
 * so per-statement means one recompute per batch instead of one per triple. The
 * trigger reads `quad` and writes `search_chunk`, so it cannot re-enter itself.
 */
CREATE FUNCTION search_sync_trigger() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM search_sync();
  RETURN NULL;
END;
$$;

CREATE TRIGGER quad_search_sync
  AFTER INSERT OR UPDATE OR DELETE ON quad
  FOR EACH STATEMENT EXECUTE FUNCTION search_sync_trigger();

CREATE TRIGGER wiki_page_search_sync
  AFTER INSERT OR UPDATE OR DELETE ON wiki_page
  FOR EACH STATEMENT EXECUTE FUNCTION search_sync_trigger();

-- The backfill. Same function as the trigger, so there is one definition of "what
-- belongs in the index" and no chance of a backfill that disagrees with the writer.
-- Idempotent, which is what makes it safe to call again from anywhere.
SELECT search_sync();
