---
type: Standard
title: Code Review Standard
description: "The single rubric for how changes are reviewed."
tags: [standards, code-review, process]
---

# Code Review Standard

**ADVISORY** — whole document. Review is human judgement by definition; no review bot is configured.

The single source of truth for how a change is reviewed, whether the reviewer is a person
or an agent. No review bot is configured; this rubric is what a reviewer is held to.

Synthesised from Google's Engineering Practices, Conventional Comments and the OWASP
code-review guidance, then grounded in the standards in this directory.

## The standard

Approve a change once it **definitely improves the overall code health of the system** — even
if it is not perfect. There is no perfect code, only better code. Do not block a net-positive
change while chasing polish; raise non-blocking suggestions and let the author decide, or file
a follow-up.

## What to look for, in priority order

Design and correctness first; style last. The linter and CI own style — reviewers own judgement.

1. **Design** — Does the change belong here and integrate cleanly with the surrounding system
   (the Next.js BFF, its Postgres-backed data layer, and any background jobs)? Does it respect
   existing API contracts, citing routes/schemas, never inventing endpoints?
2. **Correctness** — Logic errors, unhandled edge cases, off-by-one, null/undefined, race
   conditions, wrong error handling, and subtle regressions to existing behaviour.
3. **Security** — See the checklist below.
4. **Spec alignment** — Does the change satisfy what was asked, and does it hold to
   `.SPEC.md`? Flag any requirement the diff claims to deliver but does not — including a
   gate or control the change describes and did not build.
5. **API contracts & data model** — Do the API routes, Zod/TypeScript schemas, and Postgres
   tables (including RDF/SHACL shapes for graph data) referenced by the change actually exist
   and match one another? Flag breaking changes to signatures, schemas, or response shapes.
6. **Tests** — New logic has meaningful tests (not just coverage theatre); critical paths and
   edge cases are exercised; deterministic checks (build, typecheck, lint, unit/integration)
   are green. Test-first, and **the author has shown the test failing** before it passed —
   see [`testing-ts.md`](testing-ts.md). Coverage is judged through the CRAP gate, not as a
   percentage floor.
7. **Complexity, naming, comments, docs** — Within the budgets in
   [`complexity.md`](complexity.md) (cyclomatic ≤ 15, cognitive ≤ 15 enforced; length,
   params and nesting advisory). Names convey intent; comments explain _why_ — the ceiling,
   the trap, the rejected alternative — never _what_. Superseded content is deleted in the
   same change, not annotated.
8. **Style / consistency** — Only what the toolchain does not already enforce. Nit-level.

## Project-level judgement (the highest-value part)

Beyond line-by-line review, assess the change against the product goal:

- **MVP alignment.** Does this changeset move toward the current MVP criterion, or add scope
  that doesn't yet need solving? Speculative generality is complexity — call it out.
- **New-user → feature flow.** For user-facing work, trace the path a **brand-new user** takes
  from first arrival to the feature(s) this PR delivers, and check the journey holds end to end:
  - the UI states exist and wire together (routing, empty/loading/error states, forms);
  - the API routes those screens call actually exist and return the shapes the UI expects;
  - the data model (Postgres tables / RDF+SHACL) supports the flow.
    Call out any broken or missing link with `file:line` evidence. Ground this in the code, the
    gate output, and the E2E specs — and state plainly what you could and could not verify.

## Severity taxonomy

Tag every finding. Labels follow Conventional Comments; the tier drives the merge gate.

| Tier        | Meaning                                                     | Conventional Comment form                          | Merge gate                     |
| ----------- | ----------------------------------------------------------- | -------------------------------------------------- | ------------------------------ |
| **blocker** | Correctness / security / data-loss; makes code health worse | `issue (blocking):`                                | Must be resolved before merge  |
| **major**   | Real problem, not catastrophic; design or test gap          | `suggestion (blocking):` / `issue (non-blocking):` | Should fix; author may justify |
| **minor**   | Small improvement, author's discretion                      | `suggestion:` / `todo:`                            | Optional                       |
| **nit**     | Pure preference / polish                                    | `nitpick:`                                         | Never blocks                   |

Non-gating labels are encouraged where they fit: `question:` (genuine uncertainty),
`thought:` (an idea, non-blocking), and `praise:` (reinforce genuinely good work).

Anchor real findings to a `file:line`, not to prose in a summary — a finding a reader cannot
locate does not get fixed.

## Comment discipline

- **Confidence gate.** Report only findings you are **> 80% confident** are real. When unsure,
  stay silent or ask a `question:`. A false blocker costs more trust than a missed nit.
- **Cite, don't infer.** Every behaviour claim needs a `file:line` citation in the source — not
  an inference from a name.
- **Don't duplicate the toolchain.** Never report what CI, the linter, the formatter, or the
  type-checker already catches (lint, formatting, type errors, import order, style).
- **One finding per comment**, anchored to the exact line, with a concrete suggested fix where
  it helps. Give guidance and the _why_; it is the author's job to fix, not the reviewer's.
- **Cap the noise.** At most **5 nits** per review; if there are more, say "plus N similar" in
  the summary rather than posting them inline. On re-review, suppress new nits and post
  blockers/majors only.
- **Comment on the code, not the person.** Describe the code's effect ("this adds concurrency
  without a measurable benefit"), never "why did you…". Balance criticism with praise.
- **Scope to the diff.** Review the diff and the code it directly touches. Do not review
  unchanged code; skip generated files, vendored deps, and `*.lock` files. A genuine
  pre-existing bug adjacent to the change may be noted as `thought:` / `question:`, not a blocker.

## Security checklist (diff-reviewable)

Trace user-controlled input through the diff — received → validated → transformed → passed on.
Grounded in the OWASP Top 10. `pnpm semgrep` runs in CI and catches some of this; the rest is
the reviewer's:

- **Injection (A03)** — no query/command built by string concatenation with input; parameterised
  queries only; no shell exec or unsafe file paths from input; context-aware output encoding
  against XSS.
- **Broken access control (A01)** — every new/changed endpoint enforces authz server-side,
  default-deny; object-level ownership checks (no IDOR); no client-trusted role/permission fields.
- **Secrets** — no hardcoded passwords, API keys, or tokens; secrets come from a managed secret
  store only; never committed in `.env`.
- **Input validation** — validated and sanitised at boundaries via Zod; allowlist-based,
  length-bounded.
- **Crypto & auth (A02/A07)** — modern algorithms, CSPRNG for tokens/IVs, salted password
  hashing (argon2/bcrypt), TLS with hostname verification; `HttpOnly`/`Secure`/`SameSite` cookies.
- **Deserialization / SSRF (A08/A10)** — no unsafe deserialization of untrusted data; server-side
  fetches to input-derived URLs require an allowlist and block internal ranges.
- **Logging (A09)** — security events logged; secrets and PII never logged.
- **No dynamic execution** — no `eval()` or `Function()` in frontend/backend TypeScript.

## Output format

- Anchor specific findings to `file:line`. Use a summary for the project-level judgement.
- Lead the summary with a one-line tally — `2 blockers, 1 major, 4 nits`, or
  `No blocking issues.` — then the new-user-flow verdict (`yes` / `partial` / `no`) with what
  was actually verified.
- Paste the gate output. A review that asserts green without it is not evidence.

## Anti-patterns (do not)

- Do not hallucinate or infer findings without a source citation.
- Do not review unchanged code or restate linter/type-checker output.
- Do not flood with nits or re-litigate style the toolchain owns.
- Do not block a net-positive change on perfection — prefer follow-ups.
- Do not let a long rubric dilute the rules that matter: correctness, security, and whether the
  user's journey actually works.
