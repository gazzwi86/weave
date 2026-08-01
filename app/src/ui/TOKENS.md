# Design tokens: mock → Tailwind v4 mapping

Source of truth: the `<style>` `:root` blocks in `/prototype.html` (main block at
the top of the file + the wave-2a strata block). Tokens live in `src/ui/tokens.css`
inside `@theme`, so every token is also a Tailwind utility. Fonts are declared in
`src/app/globals.css` with `@theme inline` because they reference `next/font`
runtime variables.

## Colors

| Mock var                                         | Token                                                              | Utility example                 |
| ------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------- |
| `--bg`                                           | `--color-bg`                                                       | `bg-bg`                         |
| `--surface`                                      | `--color-surface`                                                  | `bg-surface`                    |
| `--raised`                                       | `--color-raised`                                                   | `bg-raised`                     |
| `--raised-strong`                                | `--color-raised-strong`                                            | `bg-raised-strong`              |
| `--overlay`                                      | `--color-overlay`                                                  | `bg-overlay`                    |
| `--hover`                                        | `--color-hover`                                                    | `hover:bg-hover`                |
| `--border-soft` / `--border` / `--border-strong` | `--color-border-soft` / `--color-border` / `--color-border-strong` | `border-border-strong`          |
| `--text` / `--text-muted` / `--text-subtle`      | `--color-text` / `--color-text-muted` / `--color-text-subtle`      | `text-text-muted`               |
| `--accent` / `--accent-hover` / `--accent-soft`  | `--color-accent` / `--color-accent-hover` / `--color-accent-soft`  | `text-accent`, `bg-accent-soft` |
| `--success` / `--warn` / `--danger`              | same names                                                         | `text-danger`                   |
| `#04222b` (ink on gradient buttons)              | `--color-on-accent`                                                | `text-on-accent`                |

## Stratum hue families (wave-2a `:root`)

`--s-generics|triggers|technology|data` → `--color-stratum-*` → `bg-stratum-generics`,
`text-stratum-data`, … Legacy per-kind hues `--k-*` → `--color-kind-*` (still used by
rules/audit/settings surfaces in the mock).

## Gradients

`--gradient-brand` → `--background-image-brand-gradient` → `bg-brand-gradient`.
`--gradient-accent` → `--background-image-accent-gradient` → `bg-accent-gradient`
(pair with `text-on-accent`).

## Radii

Mock `--radius-sm/base/lg/xl` (4/6/10/14px) → `--radius-sm/md/lg/xl` →
`rounded-sm|md|lg|xl`. Note **mock "base" = Tailwind `md`**. Pills use `rounded-full`.
Glass panels use a fixed 12px (baked into the `glass` utility).

## Spacing

Mock `--sp-1…--sp-8` are 4/8/12/16/20/24/32px, exactly Tailwind's default 4px
scale. **No custom tokens**: `--sp-1` = `p-1`, `--sp-4` = `p-4`, `--sp-8` = `p-8`.

## Type scale

Raised so `--text-md` sits at 16px (the prose base), cascading the whole
scale up proportionally. We snap neighbours to the dominant grade:

| Token       | Size | Absorbs raw px (pre-cleanup) | Typical use                             |
| ----------- | ---- | ---------------------------- | --------------------------------------- |
| `text-2xs`  | 12px | 10, 10.5                     | legend section headers, micro labels    |
| `text-xs`   | 13px | 11, 11.5                     | pills, uppercase kickers, mono counts   |
| `text-sm`   | 14px | 12, 12.5                     | buttons, sidebar/chrome, secondary text |
| `text-md`   | 16px | 13, 13.5, 14                 | default UI/table/content size           |
| `text-base` | 18px | 15, 16                       | body base, prose                        |
| `text-lg`   | 20px | 16.5                         | panel/inspector titles                  |

## Effects & motion

`--shadow-overlay` → `shadow-overlay`. `--ease-out` → `ease-out` curve
(`cubic-bezier(.2,.8,.2,1)`) via `ease-(--ease-out)` or plain CSS.
`.glass` from the mock is the `glass` utility (`@utility` in tokens.css):
translucent raised surface + 16px blur + strong border + overlay shadow + 12px radius.
