---
type: Orientation
title: How this was built
description: Why the codebase looks the way it does — the two artifacts, the library choices, and the conventions you will meet.
tags: [orientation, history, conventions]
---

This page exists so a newcomer isn't confused by the shape of what's in the
repo. See [[what-is-weave]] for what the product is and [[architecture]] for
how it's built underneath; this page is about *why* the code looks the way it
does, including a couple of decisions that will otherwise look like accidents.

## Two artifacts, and why they diverge

There are two working artifacts in this repository, and they are not kept in
lockstep on purpose. `refit-mock.html` is a single-file predecessor
prototype — one HTML document with an embedded script block covering the full
UI surface, built earlier in the project's life. `app/` is the current React
and Next.js implementation, and it is now feature-ahead of the HTML mock in
several concrete ways: a real CodeMirror 6 markdown editor for the wiki, custom
properties on entities and types, a 3D WebGL explore mode, and edge
`rationale` on relationships. None of these exist in the HTML mock.

This is a deliberate scope decision, not neglect. A review of the HTML mock
(`html-review.md`) confirms it is still in good shape on its own terms — clean
console, no dead handlers, consistent counts — and explicitly chose to *note*
the React-only features rather than port them back, precisely to "keep the
delta small." Porting a CodeMirror editor, a new data model for custom
properties, or a WebGL bundle into a single-file mock would each be a
medium-or-larger rebuild for a prototype that isn't the canonical target. If
you're reading `refit-mock.html` and wondering why the wiki editor there looks
simpler than the one in `app/`, or why entities in `app/` have properties the
HTML mock doesn't render — this is why. `app/` is the artifact to build on;
`refit-mock.html` is a frozen reference point kept current enough not to be
misleading, nothing more.

## Why CodeMirror 6 and not a WYSIWYG

This exact question has resurfaced more than once during the project and was
each time re-settled the same way: keep CodeMirror, no WYSIWYG redo. The
rationale (`t1a-wiki-editor.md`) scored six candidate markdown editors —
CodeMirror 6, Milkdown, TipTap+markdown, ProseMirror, Lexical, and
react-md-editor — against five binding criteria, with markdown
source-of-truth as the tiebreaker. A raw-markdown buffer wins that criterion
by identity: there is no serializer between what the user edits and what gets
stored, so it structurally cannot emit "questionable markdown." Every WYSIWYG
candidate keeps an internal document model and serializes back to markdown on
the way out — exactly the round-trip risk that motivated replacing the
previous editor in the first place. CodeMirror 6 also won on real
undo/redo (built-in history, versus react-md-editor's bare browser-textarea
undo) and on cost — no serializer to own and maintain.

It's worth being precise about what this decision does and doesn't settle.
`.SPEC.md` names TipTap as the intended WYSIWYG direction for the *product*
wiki editor eventually. The CodeMirror decision above is specifically about
the editor implementation that exists today in `app/src/ui/templates/wiki/EditorPane.tsx`
— it is a source editor, not a WYSIWYG surface, and that's the correct read of
the rubric rather than a scope slip: a WYSIWYG surface structurally fights the
markdown-source-of-truth criterion by hiding the markdown and regenerating it.
This page does not override or resolve that longer-term product direction; it
just explains why the current implementation looks the way it does and why
"just swap in a WYSIWYG" is not a five-minute change when it comes up again.

## Conventions you will meet in the code

A few conventions recur across the codebase and are worth recognizing on
sight:

- **`ponytail:` comments** mark a deliberate simplification, not an oversight.
  Each one names the shortcut's known ceiling and the upgrade path if it's
  ever hit — for example, a comment on the chaos-fault module notes that fault
  determinism holds only within one process, and names shared storage as the
  fix if the app ever runs more than one instance. Reading past a `ponytail:`
  comment without reading what it says is the most common way to accidentally
  "fix" something that was never broken.
- **"Deliberate mock-tier limitation" vs "actual bug"** is a distinction the
  codebase treats with real rigor, not as an excuse. One audit of
  mutation-shaped UI actions found 13 of 15 were correctly documented
  mock-tier limits and only 2 were genuine gaps — that ratio, and the habit of
  checking it, is the methodological bar to match when you find something
  that looks broken: confirm which category it's actually in before changing
  it.
- **Atomic design layering** — atoms, molecules, organisms, templates, pages —
  is enforced in practice (verified by grepping for upward imports, which
  return zero hits) but only *one* of these layering rules has actual lint
  teeth: a `no-restricted-imports` block stopping route handlers from
  importing UI atoms/molecules/organisms directly. The rest holds because
  contributors have stayed disciplined, not because tooling would catch a
  violation — see [[risks]] for the fuller technical-honesty note on this.
  Containers (the `page.tsx`/`layout.tsx` files) are kept thin by convention:
  they derive props and render one template, with no markup of their own.
- **No hardcoded displayed numbers.** Every count or stat shown in the UI —
  entity counts, violation counts, driver targets — is derived from the same
  in-memory data the tables and canvas render, computed at the point of use
  (`array.length`, a reduce over rules, and so on), never a literal written
  into a route handler or component. This is cheap today because the whole
  mock dataset fits in memory; it is one of the specific things that has to
  be redesigned, not just re-implemented, when the store swaps to a paginated
  real database (see [[risks]] for why).

## The quality gate

`pnpm quality` is the single command that gates a change, and it runs, in
order: ESLint in strict mode plus the `sonarjs` plugin, then the Vitest suite,
then a CRAP (Change Risk Anti-Patterns) maintainability score, then an OpenAPI
freshness check. The CRAP gate has a threshold of 30, and the rule around it
is explicit and has held so far: the threshold is never raised to let a
complex function through. If a change pushes a function's CRAP score toward
the ceiling, the fix is to refactor the function or add test coverage that
actually reduces the computed risk — not to relax the gate. This matters
because CRAP is gameable in one specific direction: since CRAP combines
cyclomatic complexity with coverage, adding tests without simplifying the
logic can lower the number while leaving the underlying complexity untouched.
The discipline here is to treat a near-ceiling score as a prompt to simplify,
not just a number to satisfy.
