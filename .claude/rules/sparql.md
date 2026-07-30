---
paths: ["app/src/lib/sparql/**"]
---

# SPARQL safety (spec §6, §8)

- Generated or user-derived SPARQL runs **only** on the read-only query path.
- Nothing writes to `urn:weave:graph:main` outside the proposal/merge path. No exceptions.
- `SERVICE` must be rejected before execution — federated query is SSRF.
- Never build SPARQL by string-interpolating request data. Bind values through the
  parameterised helpers in this directory.
