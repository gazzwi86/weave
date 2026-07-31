-- Goals stop being a bespoke SQL feature and become a graph kind (`goal`, generics
-- stratum, seed/data/graph.json). They never persisted through the API anyway — GET
-- /api/v1/drivers was the only reader and add/edit/delete lived entirely in client
-- state (DriversTemplate) — so this drops the two tables 0003 created for them with
-- no migration of data. `goal_link` first: it references `goal` by FK.
DROP TABLE goal_link;
DROP TABLE goal;
