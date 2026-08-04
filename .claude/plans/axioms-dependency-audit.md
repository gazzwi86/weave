# G3: the `shacl-engine` dependency audit

Measured 2026-08-04, in a scratch directory outside the repo. Nothing was
installed into `app/`, because Phase 1 is still gated on G1 and G2 and an
install is a Phase 1 task. Read this before answering G1: the query engine
choice turns on these numbers, and §19.2 task 2 would have produced the same
ones a day later.

Delete this file with the plan when the epic ships.

## What was measured

`pnpm add --save-exact shacl-engine rdf-ext` in `/tmp/shacl-audit`, and
`pnpm add --save-exact eyereasoner` in `/tmp/eye-audit`, both on pnpm 10.33.4.

| Measure | Result |
| ------- | ------ |
| Versions resolved | `shacl-engine@1.1.2`, `rdf-ext@2.6.0`, `eyereasoner@21.1.16` |
| Packages in the `shacl-engine` + `rdf-ext` tree | 421 |
| Of those, already installed in `app/` | 25 |
| **New packages the repo would carry** | **396** |
| Of the new ones: `@comunica/*` | 243 |
| Of the new ones: `@rdfjs/*` | 24 |
| Of the new ones: `@traqula/*` | 10 |
| Installed size of the runtime tree | 79 MB |
| `eyereasoner`, dev only | 19 packages, 19 MB |
| `pnpm audit --prod --audit-level high` over the new tree | No known vulnerabilities found |
| Licences across 422 packages | 398 MIT, 10 ISC, 5 BSD-2, 4 BSD-3, 2 Apache-2.0, 1 FreeBSD, 1 BlueOak-1.0.0, 1 WTFPL-or-MIT |
| Deprecated subdependencies | `node-domexception@1.0.0`, `sparqljs@3.7.4` |
| Last publish | `shacl-engine` 2026-06-30, `rdf-ext` 2025-08-31, `eyereasoner` 2026-07-25 |

For scale: `app/node_modules/.pnpm` holds 777 packages today, dev and runtime
together. Adopting `shacl-engine` grows that by 396, and every one of them is
runtime, not dev.

## Against the abort threshold

§19.2 task 2 says recommend abort on a high or critical audit finding in the
runtime tree, on a standalone tracing failure, or on an installed size out of
proportion to the epic. Taking them in order:

- **Audit: clean.** No high or critical advisories. This is not an abort.
- **Licences: clean.** All permissive, nothing copyleft, nothing to review with
  a lawyer.
- **Tracing: not yet proven, and cheap to prove.** `next.config.ts` already
  carries `serverExternalPackages: ["oxigraph"]` and an
  `outputFileTracingIncludes` entry for the `.wasm`, because tracing follows JS
  imports and never sees a data file. `shacl-engine` and comunica are plain JS
  with no side-car assets, so ordinary tracing should reach them. Proving it
  needs a standalone build, which is Phase 1 work.
- **Size: this is the finding.** 396 new runtime packages and 79 MB, of which
  243 packages are one SPARQL engine, comunica, arriving so that `sh:sparql`
  constraints can run. Weave already ships a SPARQL engine. §8.1 called the
  dependency tree the largest single cost of the epic before anything was
  installed, and the measurement agrees with it.

Two smaller signals, neither disqualifying. `rdf-ext` last published August
2025, so it is quiet rather than abandoned. Two deprecated subdependencies ride
along, `node-domexception` and `sparqljs@3.7.4`, both transitive and neither
carrying an advisory today.

## What this means for G1

The three-engine option costs 396 runtime packages and a second SPARQL engine
whose answers must be reconciled with oxigraph's. The audit finds nothing
dangerous in it: it is a size and a silent-divergence risk, not a security one.

The Core-only fallback of §8.1 loses `sh:sparql` constraints and SPARQL
targets. It extends `failingNodes` to the seven `ConstraintType`s the rule
drawer already offers: roughly 200 lines over oxigraph, zero new runtime
packages. `constraints_for` wants them and does not strictly need them.

EYE is cheap and dev-only either way: 19 packages, 19 MB, never in the runtime
image. If the differential test oracle is the part you value, it does not have
to be bought together with comunica.

Decision 5 is binding, so reversing to the fallback is a human call and not
mine. This file is the evidence for making it; it is not a recommendation to
abort.
