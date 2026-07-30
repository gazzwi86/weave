# Standards

Every rule or section in `docs/standards/**` carries one of two labels
(.AGENT_HARDENING_SPEC.md §4, "a claim without a gate is a bug"):

- MACHINE-ENFORCED, written bold with the command in parens: `(pnpm gate)` with the
  command backtick-quoted — a command that actually exists enforces
  it. The command is the first backtick-quoted string in the parentheses: a `pnpm`
  script from `app/package.json` (run as `pnpm <script>` from `app/`), or a known
  binary (`git`, `semgrep`, `docker`).
- `**ADVISORY**` — guidance. No command enforces it; reviewers do.

`app/test/standards-manifest.test.ts` walks these files, extracts every command
named by a MACHINE-ENFORCED label, and fails if the command does not exist. Claiming
MACHINE-ENFORCED with a fictional command is a test failure, not a footnote.

A whole-document label directly under the H1 applies to every section in that
document unless a section carries its own label.
