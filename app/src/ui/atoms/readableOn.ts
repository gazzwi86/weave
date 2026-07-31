/**
 * The foreground a brand colour can actually carry.
 *
 * Brand colours arrive from data (an integration's `color`, e.g. `#F38B00`), so no
 * token can be chosen ahead of time and a hardcoded `text-white` fails WCAG on every
 * light one — axe caught exactly that on three source chips on /import.
 *
 * `design/color.md` says the ratios here are computed rather than asserted, so this
 * runs the WCAG 2.x relative-luminance formula and picks whichever of ink or white
 * contrasts better against the given background.
 */

/** The deep surface from tokens.css (`--color-bg`), used as ink on light brands. */
const INK = "#0a0e14";
const WHITE = "#ffffff";

/** One sRGB channel, 0-255, linearised per WCAG 2.x. */
function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#rgb` or `#rrggbb` colour, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  const n = Number.parseInt(full, 16);
  return (
    0.2126 * channel((n >> 16) & 0xff) +
    0.7152 * channel((n >> 8) & 0xff) +
    0.0722 * channel(n & 0xff)
  );
}

/**
 * Ink or white, whichever carries more contrast on `background`. The 0.179 threshold
 * is where the two ratios cross for this ink, so a mid-tone brand tips to the side
 * that actually reads rather than to a default.
 */
export function readableOn(background: string): string {
  return luminance(background) > 0.179 ? INK : WHITE;
}
